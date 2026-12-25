/** スマホの画面で使う、音の番号（C3が0）の見え方。曲の部品は読み込まない。 */
import { NOTE_COUNT } from "./protocol";

const NAMES = ["ド", "ド#", "レ", "レ#", "ミ", "ファ", "ファ#", "ソ", "ソ#", "ラ", "ラ#", "シ"];
export const NOTES = Array.from({ length: NOTE_COUNT }, (_, i) => i);
export const noteName = (note: number) => NAMES[note % 12]!;
export const isBlackNote = (note: number) => noteName(note).endsWith("#");
const WHITES = NOTES.filter((note) => !isBlackNote(note));

/** 画面の幅に合わせた白鍵の数（7〜11）。 */
export const whiteCount = (width: number) => Math.min(11, Math.max(7, Math.floor(width / 52)));

/** start番目の白鍵からwhites個ぶんの鍵（黒鍵を含む）。範囲の外は中に寄せる。 */
export function keyRange(start: number, whites: number): { start: number; notes: number[]; max: number } {
  const max = WHITES.length - whites;
  const from = Math.min(max, Math.max(0, start));
  return { start: from, max, notes: NOTES.slice(WHITES[from], WHITES[from + whites - 1]! + 1) };
}
