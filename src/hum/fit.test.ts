import { describe, expect, it } from "vitest";
import { seededRandom } from "../audio/random";
import { stepSeconds } from "../audio/timing";
import { EXAMPLE_SONG, pitchMidi, type Note, type Song } from "../core/song";
import { midiToPitch } from "../live/pitch";
import { createPitchDetector } from "./detector";
import { fitNotes, guessKey, suggestSettings } from "./fit";
import type { FitSettings, HumKey, PitchFrame, SungNote } from "./model";
import { findNotes } from "./segment";
import { renderVoice, type Voice } from "./synth";

const PLAIN: FitSettings = { grid: 2, key: null, shift: 0, nudge: 0 };
const TIMING = { tempo: 120, totalSteps: 32 };
/** テンポ120では1拍0.5秒。 */
const sung = (...notes: [number, number, number][]): SungNote[] => notes.map(([start, end, midi]) => ({ start, end, midi }));
const short = (notes: readonly Note[]) => notes.map((n) => [n.pitch, n.start, n.length]);

describe("fitNotes", () => {
  it("マス目にそろえ、全体の遅れを引き、短い隙間はつなぐ", () => {
    const notes = sung([0.09, 0.5, 60], [0.59, 1.0, 62], [1.09, 1.4, 64], [2.09, 2.55, 65]);
    expect(short(fitNotes(notes, TIMING, PLAIN))).toEqual([["C4", 0, 4], ["D4", 4, 4], ["E4", 8, 2], ["F4", 16, 4]]);
  });
  it("同じマスに来たら長い方を残し、もう一方は隣へ", () => {
    expect(short(fitNotes(sung([0, 0.05, 60], [0.06, 0.5, 62]), TIMING, PLAIN))).toEqual([["D4", 0, 4]]);
    expect(short(fitNotes(sung([0, 0.4, 60], [0.1, 0.2, 62]), TIMING, PLAIN))).toEqual([["C4", 0, 2], ["D4", 2, 2]]);
  });
  it("ずらし、上げ下げ、キー", () => {
    const settings = { grid: 2, key: { root: 0, minor: false }, shift: 12, nudge: 2 } as const;
    expect(short(fitNotes(sung([0, 0.5, 48.6], [0.5, 1, 50]), TIMING, settings))).toEqual([["C4", 2, 4], ["D4", 6, 4]]);
    expect(short(fitNotes(sung([0, 0.5, 60]), TIMING, { ...PLAIN, nudge: 32 }))).toEqual([]);
  });
  it("手直しは最後に足し、次の音と曲の終わりで止める", () => {
    const notes = sung([0, 0.25, 60], [1, 1.5, 62], [3.5, 4, 64]);
    const edits = new Map([
      [0, { pitch: 1, length: 20 }],
      [1, { pitch: 0, length: 0, removed: true }],
      [2, { pitch: 0, length: 9 }],
    ]);
    const result = fitNotes(notes, TIMING, PLAIN, edits);
    expect(result.map((n) => n.id)).toEqual([0, 2]);
    expect(short(result)).toEqual([["C#4", 0, 22], ["E4", 28, 4]]);
  });
});

const C_MAJOR = [60, 62, 64, 65, 67, 69, 71, 72];
const scaleNotes = (midis: number[]) => midis.map((midi) => ({ midi, weight: 1 }));

describe("guessKey と suggestSettings", () => {
  it("はっきりしたキーだけ返す", () => {
    expect(guessKey(scaleNotes([60, 62, 64, 65, 67, 67, 69, 71, 60, 64]))).toEqual({ root: 0, minor: false });
    expect(guessKey(scaleNotes([60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71]))).toBeNull();
    expect(guessKey(scaleNotes([60, 60]))).toBeNull();
  });
  const song: Song = { ...EXAMPLE_SONG, melody: C_MAJOR.map((midi, i) => ({ pitch: midiToPitch(midi), start: i * 2, length: 2 })) };
  const line = (midis: number[], seconds = 0.5) => sung(...midis.map((m, i): [number, number, number] => [i * seconds, (i + 1) * seconds, m]));
  it("音域はオクターブで合わせる", () => {
    expect(suggestSettings(line([48, 50, 52, 53, 55]), song, "melody")).toMatchObject({ grid: 2, shift: 12, key: { root: 0 } });
    expect(suggestSettings(line([72, 74, 76, 77, 79]), song, "bass").shift).toBe(-24);
  });
  it("曲のキーに合わないときは、少しだけ動かす", () => {
    expect(suggestSettings(line([61, 63, 65, 66, 68, 70, 72]), song, "melody").shift).toBe(-1);
  });
  it("短い音が多ければ細かくする", () => {
    expect(suggestSettings(line([60, 62, 64, 65, 67, 69], 0.14), song, "melody").grid).toBe(1);
  });
});

// ここから、合成した声を通して測る。
const CONDITIONS: Record<string, Voice> = {
  きれい: {},
  ビブラート: { vibrato: 1, vibratoHz: 5.5 },
  しゃくり: { scoop: true },
  ハミング: { style: "hum" },
  雑音: { noise: 0.05 },
  小さい声: { gain: 0.012, noise: 0.01 },
  カウント音: { click: 0.3 },
  全部入り: { style: "ta", vibrato: 0.5, scoop: true, noise: 0.03, gain: 0.05, click: 0.1 },
};
/** 人らしいずれ。どの条件にも入れる。 */
const HUMAN: Voice = { detune: 0.3, jitter: 0.025, delay: 0.06 };

interface Truth {
  readonly start: number;
  readonly length: number;
  readonly midi: number;
}
function melody(random: () => number): { tempo: number; key: HumKey; notes: Truth[] } {
  const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)]!;
  const [low, high] = pick([[45, 57], [57, 81]] as const);
  const key = { root: Math.floor(random() * 12), minor: false };
  const scale = Array.from({ length: high - low + 1 }, (_, i) => low + i).filter((m) =>
    [0, 2, 4, 5, 7, 9, 11].includes((m - key.root + 120) % 12),
  );
  const notes: Truth[] = [];
  let degree = Math.floor(random() * scale.length);
  for (let start = 0; start < 56; ) {
    const length = pick([2, 2, 4, 4, 8]);
    degree = Math.max(0, Math.min(scale.length - 1, degree + pick([-2, -1, -1, 0, 1, 1, 2, 3, -3])));
    notes.push({ start, length, midi: scale[degree]! + 0 });
    start += length + (random() < 0.15 ? pick([2, 4]) : 0);
  }
  return { tempo: pick([80, 110, 140]), key, notes };
}

const RATE = Number(process.env.HUM_RATE ?? 16000);
function hear(truth: ReturnType<typeof melody>, voice: Voice, seed: number): SungNote[] {
  const step = stepSeconds(truth.tempo);
  const { samples, origin } = renderVoice(
    truth.notes.map((n) => ({ start: n.start * step, end: (n.start + n.length) * step, midi: n.midi })),
    { ...HUMAN, offset: (seed % 7) / 10 - 0.3, ...voice, sampleRate: RATE, tempo: truth.tempo, seed },
  );
  const frames: PitchFrame[] = [];
  const detector = createPitchDetector(RATE, ({ sample, ...f }) => frames.push({ ...f, time: (sample - origin) / RATE }));
  for (let i = 0; i < samples.length; i += 128) detector.push({ frame: i, samples: samples.subarray(i, i + 128) });
  return findNotes(frames);
}

function measure(voice: Voice, seeds: number[]) {
  let truthCount = 0, found = 0, onset = 0, whole = 0, keyed = 0, keyedFound = 0;
  for (const seed of seeds) {
    const truth = melody(seededRandom(seed));
    const heard = hear(truth, voice, seed);
    const timing = { tempo: truth.tempo, totalSteps: 64 };
    const match = (settings: FitSettings) => {
      const notes = fitNotes(heard, timing, settings);
      const hits = notes.flatMap((n) => truth.notes.filter((t) => t.start === n.start && t.midi === pitchMidi(n.pitch)).map((t) => ({ t, n })));
      return { notes: notes.length, onset: hits.length, whole: hits.filter(({ t, n }) => t.length === n.length).length };
    };
    const plain = match(PLAIN);
    const withKey = match({ ...PLAIN, key: truth.key });
    truthCount += truth.notes.length;
    found += plain.notes;
    onset += plain.onset;
    whole += plain.whole;
    keyed += withKey.onset;
    keyedFound += withKey.notes;
  }
  const score = (hit: number, n: number) => ({ p: hit / n, r: hit / truthCount, f: (2 * hit) / (n + truthCount) });
  return { onset: score(onset, found), whole: score(whole, found), keyed: score(keyed, keyedFound) };
}

const first = Number(process.env.HUM_SEED ?? 1);
const many = Number(process.env.HUM_COUNT ?? 0);
const seeds = Array.from({ length: many || 5 }, (_, i) => first + i);

describe("合成した声の聞き取り", () => {
  /** 始まりと高さ、長さも、のF値の下限。 */
  const floors: Record<string, [number, number]> = {
    きれい: [0.98, 0.97], ビブラート: [0.92, 0.9], しゃくり: [0.94, 0.93], ハミング: [0.95, 0.92],
    雑音: [0.98, 0.97], 小さい声: [0.98, 0.97], カウント音: [0.98, 0.97], 全部入り: [0.9, 0.88],
  };
  it.each(Object.entries(CONDITIONS))("%s", (name, voice) => {
    const result = measure(voice, seeds);
    const percent = (s: { p: number; r: number; f: number }) => [s.p, s.r, s.f].map((v) => (v * 100).toFixed(1)).join("/");
    if (many) process.stdout.write(`${name}\t始まり ${percent(result.onset)}\t長さも ${percent(result.whole)}\tキーあり ${percent(result.keyed)}\n`);
    expect(result.onset.f).toBeGreaterThanOrEqual(floors[name]![0]);
    expect(result.whole.f).toBeGreaterThanOrEqual(floors[name]![1]);
  }, many ? 600000 : 20000);
});
