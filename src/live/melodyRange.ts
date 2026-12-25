import { PITCHES, type Note, type Pitch } from "../core/song";

/*
 * 打ち込み画面に出す音の範囲。いつも3オクターブ（ドから3つ上のドまで）で、
 * 一番低いドのオクターブの番号（C3〜C6なら3）で表す。
 */

export const MIN_LOW = 1;
export const MAX_LOW = 5;
export const DEFAULT_LOW = 3;
const SIZE = 37;

const lowIndex = (low: number) => (low - MIN_LOW) * 12;
const clamp = (low: number) => Math.min(MAX_LOW, Math.max(MIN_LOW, low));

/** 低い音から順の、範囲の音。 */
export function rangePitches(low: number): readonly Pitch[] {
  return PITCHES.slice(lowIndex(low), lowIndex(low) + SIZE);
}

/** 範囲より下と上にある音符の数。 */
export function countOutside(notes: readonly Note[], low: number): { below: number; above: number } {
  const from = lowIndex(low);
  const at = notes.map((note) => PITCHES.indexOf(note.pitch));
  return {
    below: at.filter((index) => index < from).length,
    above: at.filter((index) => index >= from + SIZE).length,
  };
}

/** 曲や列を開いたときの範囲。一番多く入る所で、同じ数なら最初の範囲に近い方。 */
export function fitRange(notes: readonly Note[]): number {
  const outside = (low: number) => {
    const { below, above } = countOutside(notes, low);
    return below + above;
  };
  // 並びは最初の範囲に近い順
  return [DEFAULT_LOW, 2, 4, 1, 5].reduce((best, low) => (outside(low) < outside(best) ? low : best));
}

/** その音が見える範囲。見えていれば動かさず、動かすときは最小限にする。 */
export function revealRange(low: number, pitch: Pitch): number {
  const index = PITCHES.indexOf(pitch);
  if (index < lowIndex(low)) return clamp(MIN_LOW + Math.floor(index / 12));
  if (index >= lowIndex(low) + SIZE) return clamp(MIN_LOW + Math.ceil((index - SIZE + 1) / 12));
  return low;
}

/** 足された音符が見える範囲。場所（高さと始まり）が前になかったものを、足されたとみなす。 */
export function revealAdded(low: number, before: readonly Note[], after: readonly Note[]): number {
  const had = new Set(before.map((note) => `${note.pitch}:${note.start}`));
  return after.filter((note) => !had.has(`${note.pitch}:${note.start}`)).reduce((current, note) => revealRange(current, note.pitch), low);
}
