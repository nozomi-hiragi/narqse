/** 指で弾く画面の、音の番号（0はド）の並べ方。計算だけで、曲の部品は読み込まない。 */

const NAMES = ["ド", "ド#", "レ", "レ#", "ミ", "ファ", "ファ#", "ソ", "ソ#", "ラ", "ラ#", "シ"];
export const noteName = (note: number) => NAMES[note % 12]!;
export const isBlackNote = (note: number) => noteName(note).endsWith("#");

/** スマホ接続の画面の音の数（C3〜C6）。 */
const PHONE_NOTES = 37;

export interface WhiteOptions {
  keyWidth?: number;
  min?: number;
  max?: number;
}

/** 画面の幅に合わせた白鍵の数。最初の値は、スマホ接続の画面の7〜11。 */
export const whiteCount = (width: number, { keyWidth = 52, min = 7, max = 11 }: WhiteOptions = {}) =>
  Math.min(max, Math.max(min, Math.floor(width / keyWidth)));

/** start番目の白鍵からwhites個ぶんの鍵（黒鍵を含む）。範囲の外は中に寄せる。 */
export function keyRange(start: number, whites: number, noteCount = PHONE_NOTES): { start: number; notes: number[]; max: number } {
  const all = Array.from({ length: noteCount }, (_, note) => note);
  const white = all.filter((note) => !isBlackNote(note));
  const max = white.length - whites;
  const from = Math.min(max, Math.max(0, start));
  return { start: from, max, notes: all.slice(white[from], white[from + whites - 1]! + 1) };
}

/** 上の段へ1つで上がる半音の数。キー配置の「パッドの並び」と同じ。 */
const ROW_STEP = 5;

/**
 * 格子の番号を、上の段から並べる。右へ1つで半音、上の段へ1つで半音5つ上がり、左下が start。
 * start は、はみ出すマスが出ないように中へ寄せる。それでも入らないマスは null。
 */
export function gridCells(start: number, cols: number, rows: number, noteCount: number) {
  const max = Math.max(0, noteCount - 1 - ((rows - 1) * ROW_STEP + cols - 1));
  const from = Math.min(max, Math.max(0, start));
  const cells = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const note = from + (rows - 1 - row) * ROW_STEP + col;
      return note < noteCount ? note : null;
    }),
  );
  return { start: from, max, cells };
}
