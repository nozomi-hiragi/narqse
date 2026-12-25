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
