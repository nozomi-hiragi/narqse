/** 指の上下の動きの計算。画面を回しているときは、画面の横が、弾く人の上下になる。 */
import type { Turn } from "./turn";

export interface Point {
  x: number;
  y: number;
}

/** これだけ動くまでは効かせない（px）。 */
const REST_PX = 12;

/** 触れ始めからの、弾く人から見た上向きの移動量（px）。 */
export function upDistance(turn: Turn, start: Point, now: Point): number {
  if (turn === "right") return now.x - start.x;
  if (turn === "left") return start.x - now.x;
  return start.y - now.y;
}

/** 当たりを調べる場所。弾く人の上下の座標は、触れ始めのまま（同じ段から外れない）。 */
export const lockPoint = (turn: Turn, start: Point, now: Point): Point =>
  turn === "none" ? { x: now.x, y: start.y } : { x: start.x, y: now.y };

/** 効かない幅を超えた分だけ。 */
export const slideAmount = (up: number): number => Math.sign(up) * Math.max(0, Math.abs(up) - REST_PX);

/** 横長のつまみの、左端から右端までのどこを指しているか（0〜1）。画面を回していても、つまみに沿って測る。 */
export function ratioAlong(turn: Turn, box: { left: number; top: number; right: number; bottom: number }, { x, y }: Point, inset = 0): number {
  const [from, to, at] =
    turn === "right" ? [box.top, box.bottom, y] : turn === "left" ? [-box.bottom, -box.top, -y] : [box.left, box.right, x];
  return Math.min(1, Math.max(0, (at - from - inset) / Math.max(1, to - from - inset * 2)));
}
