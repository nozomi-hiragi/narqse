import { scaleRole } from "../core/keys";
import { PITCHES, type Note, type Pitch, type SongKey } from "../core/song";

/* 打ち込み画面に出す行。いつも全部の高さを出し、縦にスクロールする。 */

/** 音符がないときに見せる範囲。 */
const EMPTY: readonly [Pitch, Pitch] = ["C4", "G4"];

/** 出す行。高い音から順。scaleOnly なら、どのキーでもスケールから外れる音を隠す。keep の音は隠さない。 */
export function shownRows(keys: readonly SongKey[], scaleOnly: boolean, keep: ReadonlySet<Pitch>): Pitch[] {
  return PITCHES
    .filter((pitch) => !scaleOnly || keep.has(pitch) || keys.some((key) => scaleRole(pitch, key) !== "out"))
    .reverse();
}

/** 音符のある高さの、一番低い音から一番高い音まで。閉じた段と、開いたときに真ん中に出す所に使う。 */
export function usedRange(notes: readonly Note[]): { low: number; high: number } {
  const at = notes.length > 0 ? notes.map(({ pitch }) => PITCHES.indexOf(pitch)) : EMPTY.map((pitch) => PITCHES.indexOf(pitch));
  return { low: Math.min(...at), high: Math.max(...at) };
}

/** 足された音符。場所（高さと始まり）が前になかったものを、足されたとみなす。 */
export function addedNotes(before: readonly Note[], after: readonly Note[]): Note[] {
  const had = new Set(before.map(({ pitch, start }) => `${pitch}:${start}`));
  return after.filter(({ pitch, start }) => !had.has(`${pitch}:${start}`));
}
