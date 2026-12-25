// 歌った音を、マス目とキーにそろえた音符にする。
import { stepSeconds } from "../audio/timing";
import { pitchMidi, songSteps, type NotePart, type Song } from "../core/song";
import { midiToPitch } from "../live/pitch";
import type { Candidate, FitSettings, HumKey, NoteEdit, SungNote } from "./model";

/** 人の入りの遅れと、端末が報告しない遅れを探す範囲（秒）。 */
const MIN_DELAY = -0.04;
const MAX_DELAY = 0.18;
/** これ以下の隙間は、つなげて歌ったとみなす。 */
const LEGATO_SEC = 0.12;

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** 始まりがマス目（ふつうは半拍）に一番よく合う、全体の遅れ。 */
function delaySeconds(sung: readonly SungNote[], unit: number): number {
  if (sung.length < 3) return 0;
  let best = 0;
  let bestCost = Infinity;
  for (let ms = MIN_DELAY * 1000; ms <= MAX_DELAY * 1000; ms += 2) {
    const delay = ms / 1000;
    let sum = 0;
    for (const { start } of sung) sum += Math.abs(mod(start - delay + unit / 2, unit) - unit / 2);
    // 同じくらい合うなら、ずらさない方を選ぶ。
    const cost = sum / sung.length + 0.05 * Math.abs(delay);
    if (cost < bestCost) [best, bestCost] = [delay, cost];
  }
  return best;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];

const inScale = (midi: number, key: HumKey) => (key.minor ? MINOR_SCALE : MAJOR_SCALE).includes(mod(midi - key.root, 12));

/** 小数の高さに一番近い、音階の音。 */
function snap(midi: number, key: HumKey | null): number {
  if (!key) return Math.round(midi);
  const around = Math.floor(midi);
  return [-1, 0, 1, 2, 3]
    .map((d) => around + d)
    .filter((n) => inScale(n, key))
    .reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
}

interface Placed {
  readonly id: number;
  readonly midi: number;
  readonly sung: SungNote;
  start: number;
  end: number;
}

export function fitNotes(
  sung: readonly SungNote[],
  timing: { tempo: number; totalSteps: number },
  settings: FitSettings,
  edits?: ReadonlyMap<number, NoteEdit>,
): Candidate[] {
  const step = stepSeconds(timing.tempo);
  const { grid, key, shift, nudge } = settings;
  // 半拍より細かい音があるときに半拍へ合わせると、遅れを取り違える。
  const delay = delaySeconds(sung, Math.min(grid, 2) * step);
  const snapStep = (seconds: number) => Math.round((seconds - delay) / step / grid) * grid;
  const all: Placed[] = sung.map((note, id) => {
    const start = snapStep(note.start);
    return { id, midi: note.midi, sung: note, start, end: Math.max(start + grid, snapStep(note.end)) };
  });

  // 単音なので、同じマスには長く歌った方を残す。もう一方は空いている隣へ。
  const slots = new Map<number, Placed>();
  const losers: Placed[] = [];
  const length = (p: Placed) => p.sung.end - p.sung.start;
  for (const note of all) {
    const other = slots.get(note.start);
    if (other) losers.push(length(note) > length(other) ? other : note);
    if (!other || length(note) > length(other)) slots.set(note.start, note);
  }
  for (const note of losers) {
    const side = note.sung.start < slots.get(note.start)!.sung.start ? -grid : grid;
    const start = note.start + side;
    if (start < 0 || slots.has(start)) continue;
    slots.set(start, { ...note, start, end: Math.max(start + grid, note.end) });
  }

  const placed = [...slots.values()].sort((a, b) => a.start - b.start);
  placed.forEach((note, i) => {
    const next = placed[i + 1];
    if (next && (note.end > next.start || next.sung.start - note.sung.end <= LEGATO_SEC)) note.end = next.start;
  });

  const kept = placed.flatMap((note) => {
    const start = Math.max(0, note.start + nudge);
    const end = Math.min(timing.totalSteps, note.end + nudge);
    const edit = edits?.get(note.id);
    if (end <= start || edit?.removed) return [];
    const midi = pitchMidi(midiToPitch(snap(note.midi + shift, key))) + (edit?.pitch ?? 0);
    return [{ id: note.id, pitch: midiToPitch(midi), start, length: end - start, grow: edit?.length ?? 0 }];
  });
  return kept.map(({ grow, ...note }, i) => {
    const limit = (kept[i + 1]?.start ?? timing.totalSteps) - note.start;
    return grow ? { ...note, length: Math.max(1, Math.min(limit, note.length + grow)) } : note;
  });
}

// Krumhansl-Kesslerの、キーの中での各音の重み。
const MAJOR_WEIGHTS = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_WEIGHTS = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: readonly number[], b: readonly number[]): number {
  const mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i]! - ma) * (b[i]! - mb);
    aa += (a[i]! - ma) ** 2;
    bb += (b[i]! - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export function guessKey(notes: readonly { midi: number; weight: number }[]): HumKey | null {
  const histogram = new Array<number>(12).fill(0);
  for (const { midi, weight } of notes) histogram[mod(Math.round(midi), 12)]! += weight;
  if (histogram.filter((w) => w > 0).length < 3) return null;
  const scored = [false, true]
    .flatMap((minor) =>
      Array.from({ length: 12 }, (_, root) => {
        const weights = minor ? MINOR_WEIGHTS : MAJOR_WEIGHTS;
        return { root, minor, score: correlation(histogram, weights.map((_, pc) => weights[mod(pc - root, 12)]!)) };
      }),
    )
    .sort((a, b) => b.score - a.score);
  const best = scored[0]!;
  // 平行調は音階が同じなので、音階の違うキーと比べて差がなければ、決めない。
  const scale = (k: HumKey) => mod(k.root + (k.minor ? 3 : 0), 12);
  const rival = scored.find((k) => scale(k) !== scale(best))!;
  return best.score >= 0.6 && best.score - rival.score >= 0.03 ? { root: best.root, minor: best.minor } : null;
}

export function suggestSettings(sung: readonly SungNote[], song: Song, part: NotePart): FitSettings {
  const timing = { tempo: song.tempo, totalSteps: songSteps(song) };
  const count = (grid: 1 | 2) => fitNotes(sung, timing, { grid, key: null, shift: 0, nudge: 0 }).length;
  const fine = count(1);
  const grid = fine && fine - count(2) >= fine * 0.1 ? 1 : 2;

  const written = [song, ...song.otherPatterns].flatMap((p) => [...p.melody, ...p.bass]);
  const songKey =
    written.length >= 4 ? guessKey(written.map((n) => ({ midi: pitchMidi(n.pitch), weight: n.length }))) : null;
  const weighted = sung.map((n) => ({ midi: n.midi, weight: n.end - n.start }));
  const key = songKey ?? guessKey(weighted);

  let shift = 0;
  if (sung.length) {
    const middle = sung.map((n) => n.midi).sort((a, b) => a - b)[sung.length >> 1]!;
    shift = 12 * Math.round(((part === "bass" ? 53.5 : 67.5) - middle) / 12);
  }
  if (songKey) {
    const total = weighted.reduce((sum, n) => sum + n.weight, 0);
    const fits = (add: number) =>
      weighted.reduce((sum, n) => sum + (inScale(Math.round(n.midi + add), songKey) ? n.weight : 0), 0) / total;
    if (total && fits(shift) < 0.85) {
      shift += [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5, 6].find((add) => fits(shift + add) >= 0.95) ?? 0;
    }
  }
  return { grid, key, shift, nudge: 0 };
}
