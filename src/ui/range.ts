import { useSyncExternalStore } from "react";
import { BARS_MAX, STEPS_PER_BAR, stretch, type Length } from "../core/song";

/** 曲の頭と終わりの印を動かしている間の、外へ広げたステップ数（負なら縮める）。離すまでは曲の中身を変えない。 */
export interface RangeEdit {
  start: number;
  end: number;
  /** つかんでいる印と、つかんだときの1マスの幅（px）、その外へ動かせるステップ数。 */
  held?: { side: Side; width: number; room: number };
}
export type Side = "start" | "end";

const NONE: RangeEdit = { start: 0, end: 0 };
let edit = NONE;
const listeners = new Set<() => void>();

export const rangeStore = {
  get: () => edit,
  set(next: RangeEdit | null) {
    const value = next ?? NONE;
    if (value.start === edit.start && value.end === edit.end && value.held === edit.held) return;
    edit = value;
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
export const useRange = () => useSyncExternalStore(rangeStore.subscribe, rangeStore.get);

/** by を、曲の長さの決まりに収まる所までにする。 */
export function fitEdge(length: Length, side: Side, by: number): number {
  let at = Math.min(BARS_MAX * STEPS_PER_BAR, Math.max(-BARS_MAX * STEPS_PER_BAR, by));
  while (at !== 0 && !stretch(length, { [side]: at })) at -= Math.sign(at);
  return at;
}
