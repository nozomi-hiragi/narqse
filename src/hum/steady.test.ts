import { describe, expect, it } from "vitest";
import { createPitchDetector } from "./detector";
import type { PitchFrame } from "./model";
import { followPitch, steadyPitch, trackPitch } from "./steady";
import { renderVoice, type Voice } from "./synth";

const RATE = 16000;
const MELODY = [48, 55, 60, 64, 67, 62, 72, 69];
const NOTE_SEC = 0.6;

function analyze(samples: Float32Array, origin: number): PitchFrame[] {
  const frames: PitchFrame[] = [];
  const detector = createPitchDetector(RATE, (f) => frames.push({ ...f, time: (f.sample - origin) / RATE }));
  for (let i = 0; i < samples.length; i += 128) detector.push({ frame: i, samples: samples.subarray(i, i + 128) });
  return frames;
}

/** マイクと同じように1フレームずつ進めて、press の時刻に光っている音を返す。 */
function pressed(frames: readonly PitchFrame[], presses: readonly number[]): (number | null)[] {
  let note: number | null = null;
  let next = 0;
  return presses.map((at) => {
    // 窓の後ろ半分が届くまで、フレームはできない
    for (; next < frames.length && frames[next]!.time + 0.016 <= at; next++) {
      const now = frames[next]!.time;
      note = trackPitch(note, frames.slice(Math.max(0, next - 300), next + 1), now).note;
    }
    return note;
  });
}

/** 各音を from〜to 秒の所で押して、正しい半音だった割合（%）。 */
function score(voice: Voice, from: number, to: number, gap = 0): number {
  let right = 0;
  let total = 0;
  for (const seed of [1, 2, 3]) {
    const notes = MELODY.map((midi, i) => ({ midi, start: i * (NOTE_SEC + gap), end: i * (NOTE_SEC + gap) + NOTE_SEC }));
    const { samples, origin } = renderVoice(notes, { sampleRate: RATE, tempo: 120, seed, ...voice });
    const presses = notes.flatMap((n) => Array.from({ length: 12 }, (_, i) => ({ at: n.start + from + ((to - from) * i) / 11, midi: n.midi })));
    const got = pressed(analyze(samples, origin), presses.map((p) => p.at));
    right += got.filter((note, i) => note === presses[i]!.midi).length;
    total += got.length;
  }
  return (100 * right) / total;
}

/** 基音が主の、楽器に近い音。 */
function toneScore(): number {
  const samples = new Float32Array(MELODY.length * RATE * NOTE_SEC);
  let phase = 0;
  for (let s = 0; s < samples.length; s++) {
    phase += (2 * Math.PI * 440 * 2 ** ((MELODY[Math.floor(s / RATE / NOTE_SEC)]! - 69) / 12)) / RATE;
    samples[s] = 0.2 * Math.sin(phase) + 0.03 * Math.sin(2 * phase);
  }
  const presses = MELODY.flatMap((midi, n) => Array.from({ length: 12 }, (_, i) => ({ at: n * NOTE_SEC + 0.2 + i * 0.035, midi })));
  const got = pressed(analyze(samples, 0), presses.map((p) => p.at));
  return (100 * got.filter((note, i) => note === presses[i]!.midi).length) / got.length;
}

describe("trackPitch で押した瞬間の半音", () => {
  it.each([
    ["きれいな声", 98, () => score({}, 0.2, 0.6)],
    ["楽器に近い音", 98, toneScore],
    ["ビブラート（±1半音）", 90, () => score({ vibrato: 1 }, 0.3, 0.6)],
    ["雑音", 95, () => score({ noise: 0.1 }, 0.2, 0.6)],
    ["小さい声", 98, () => score({ gain: 0.01 }, 0.2, 0.6)],
    ["途切れた直後", 98, () => score({}, 0.65, 0.95, 0.4)],
    ["次の音へ移って150ms", 95, () => score({}, 0.15, 0.17)],
  ])("%sは%i%以上", (name, least, run) => {
    const rate = run();
    console.log(`${name}: ${rate.toFixed(1)}%`);
    expect(rate).toBeGreaterThanOrEqual(least);
  });
});

describe("steadyPitch", () => {
  const frames = (midi: (i: number) => number | null, count = 50): PitchFrame[] =>
    Array.from({ length: count }, (_, i) => ({ time: i * 0.01, midi: midi(i), clarity: 0.95, level: 0.1 }));

  it("声がなければnull。途切れたあとは、今の音にしない", () => {
    expect(steadyPitch([], 0)).toBeNull();
    expect(steadyPitch(frames(() => null), 0.5)).toBeNull();
    expect(steadyPitch(frames((i) => (i < 20 ? 60 : null)), 0.5)).toBeNull();
    expect(trackPitch(60, frames(() => null), 0.5)).toEqual({ note: 60, live: false });
  });

  it("一瞬のオクターブ違いは除く", () => {
    expect(steadyPitch(frames((i) => (i % 9 === 0 ? 72 : 60)), 0.5)).toBeCloseTo(60);
  });

  it("揺れすぎはnull", () => {
    expect(steadyPitch(frames((i) => 60 + ((i * 7) % 11)), 0.5)).toBeNull();
  });
});

describe("followPitch", () => {
  it("境目では、前の半音のまま", () => {
    expect(followPitch(null, 60.4)).toBe(60);
    expect(followPitch(60, 60.55)).toBe(60);
    expect(followPitch(60, 60.65)).toBe(61);
    expect(followPitch(61, 60.45)).toBe(61);
    expect(followPitch(60, 67.1)).toBe(67);
  });
});
