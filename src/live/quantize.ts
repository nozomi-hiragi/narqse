import type { Note } from "../core/song";

/**
 * 弾いた音を曲のマス目に合わせる。
 * position は押したときの位置（小数のステップ）、held は押していた長さ（ステップ数）。
 * 終わりの位置ではなく長さで受け取るので、ループをまたいでも逆転しない。
 */
export function quantizeNote(position: number, held: number, totalSteps: number): Pick<Note, "start" | "length"> {
  const rounded = Math.round(position);
  // 曲の終わりに丸まった音は、次の周の頭の音。終わりの位置も同じだけ戻す。
  const wrap = rounded >= totalSteps ? totalSteps : 0;
  const start = rounded - wrap;
  const end = Math.round(position + held) - wrap;
  return { start, length: Math.min(totalSteps - start, Math.max(1, end - start)) };
}
