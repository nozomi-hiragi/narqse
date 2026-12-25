import { isBlackKey, KEY_PITCHES, PITCHES, type Pitch } from "../core/song";

/*
 * 横にスクロールする鍵盤の位置の計算。位置は白鍵の数で数え、left は左端（途中なら小数）。
 */

export const WHITES: readonly Pitch[] = PITCHES.filter((pitch) => !isBlackKey(pitch));

/** 枠の幅にちょうど入る白鍵の数。せまい画面は1オクターブ半。 */
export const visibleWhites = (narrow: boolean): number => (narrow ? 11 : 22);

export function clampLeft(left: number, visible: number): number {
  return Math.min(WHITES.length - visible, Math.max(0, left));
}

/** 弾く高さに合った位置。四捨五入したオクターブだけ、最初の位置（広い画面はC3、せまい画面はC4）から動かす。 */
export function homeLeft(offset: number, narrow: boolean): number {
  const octaves = Math.sign(offset) * Math.round(Math.abs(offset) / 12);
  const first = WHITES.indexOf(narrow ? "C4" : KEY_PITCHES[0]!);
  return clampLeft(first + octaves * 7, visibleWhites(narrow));
}

/** その音が左から何番目の白鍵か。黒鍵は左どなり。 */
const whiteIndex = (pitch: Pitch) =>
  PITCHES.slice(0, PITCHES.indexOf(pitch) + 1).filter((each) => !isBlackKey(each)).length - 1;

/** その音が見える位置。見えていれば動かさず、動かすときは最小限にする。 */
export function revealLeft(left: number, visible: number, pitch: Pitch): number {
  // 黒鍵は、両隣の白鍵が入るようにする
  const low = whiteIndex(pitch);
  const high = isBlackKey(pitch) ? low + 1 : low;
  if (low < left) return low;
  if (high + 1 > left + visible) return clampLeft(high + 1 - visible, visible);
  return left;
}

/** 半分以上見えている白鍵の、最初と最後の番号。 */
export function shownRange(left: number, visible: number): { first: number; last: number } {
  // 端数の誤差で1つずれないようにする
  return { first: Math.ceil(left - 0.501), last: Math.floor(left + visible - 0.499) };
}

/** その鍵が見えているか。黒鍵は両隣の白鍵で決める。 */
export function isShown(pitch: Pitch, { first, last }: { first: number; last: number }): boolean {
  const low = whiteIndex(pitch);
  return low >= first && low + (isBlackKey(pitch) ? 1 : 0) <= last;
}
