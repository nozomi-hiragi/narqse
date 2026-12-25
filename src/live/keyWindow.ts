import { isBlackKey, KEY_PITCHES, PITCHES, type Pitch } from "../core/song";

/** せまい画面の鍵盤で、一度に出す白鍵の数（1オクターブ半）。 */
export const WINDOW_WHITES = 11;
const WHITES = PITCHES.filter((pitch) => !isBlackKey(pitch));
const LAST_START = WHITES.length - WINDOW_WHITES;
/** 最初はC4から出す。 */
export const DEFAULT_START = WHITES.indexOf("C4");

export function clampStart(start: number): number {
  return Math.min(LAST_START, Math.max(0, start));
}

export function canShift(start: number, direction: -1 | 1): boolean {
  return clampStart(start + direction) !== start;
}

/** 「低い音へ」「高い音へ」で、1オクターブずつ動かす。 */
export function shiftStart(start: number, direction: -1 | 1): number {
  return clampStart(start + direction * 7);
}

/** その音が見える位置。見えていれば動かさず、動かすときは最小限にする。 */
export function revealStart(start: number, pitch: Pitch): number {
  // 黒鍵は、両隣の白鍵が出ているときだけ出る
  const low = WHITES.filter((white) => PITCHES.indexOf(white) <= PITCHES.indexOf(pitch)).length - 1;
  const high = isBlackKey(pitch) ? low + 1 : low;
  if (low < start) return low;
  if (high > start + WINDOW_WHITES - 1) return clampStart(high - WINDOW_WHITES + 1);
  return start;
}

/** その位置で出る鍵（黒鍵を含む）。 */
export function windowPitches(start: number): readonly Pitch[] {
  const from = PITCHES.indexOf(WHITES[start]!);
  const to = PITCHES.indexOf(WHITES[start + WINDOW_WHITES - 1]!);
  return PITCHES.slice(from, to + 1);
}

/** 広い画面の鍵盤に出す3オクターブ。弾く高さに近いオクターブだけ、C3〜C6から動かす。 */
export function offsetPitches(offset: number): readonly Pitch[] {
  const octaves = Math.sign(offset) * Math.round(Math.abs(offset) / 12);
  const from = PITCHES.indexOf(KEY_PITCHES[0]!) + octaves * 12;
  return PITCHES.slice(from, from + KEY_PITCHES.length);
}
