/** 選べる幅（上下それぞれ、半音の数）。 */
export const BEND_RANGES = [2, 7, 12] as const;
export type BendRange = `${(typeof BEND_RANGES)[number]}`;
export const DEFAULT_BEND_RANGE: BendRange = "2";

/** 真ん中から端まで動かすのに要る、マウスの移動量（px）。 */
export const BEND_TRAVEL = 200;

/** 位置（-1〜1、上がプラス）を、マウスの縦の移動量だけ動かす。画面の座標は下がプラス。 */
export function moveBend(position: number, movementY: number): number {
  return Math.min(1, Math.max(-1, position - movementY / BEND_TRAVEL));
}

/** 今のずれの表示。0に丸まるときは符号を付けない。 */
export function bendLabel(semitones: number): string {
  const rounded = Math.round(semitones * 10) / 10;
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(1)}`;
}
