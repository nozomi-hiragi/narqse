import { createContext, useContext } from "react";
import { patternSteps, STEPS_PER_BAR, STEPS_PER_BEAT, type Length } from "../core/song";

/** 曲の頭が、1小節目の頭から数えて何マス目か。手前なら負。 */
export const PhaseContext = createContext(0);
export const usePhase = () => useContext(PhaseContext);

/** 小節の中の何マス目か。 */
export const inBar = (step: number, phase: number) => (((step + phase) % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
/** 小節の番号。始まりの印を動かしても変わらない。1小節目より前は0以下。 */
export const barNumber = (step: number, phase: number) => Math.floor((step + phase) / STEPS_PER_BAR) + 1;
/** 目盛りに出す小節の番号。1小節目の手前は、近いほうから−1、−2（0はない）。 */
export const barMark = (step: number, phase: number) => {
  const bar = barNumber(step, phase);
  return bar > 0 ? String(bar) : `−${1 - bar}`;
};
export const barName = (step: number, phase: number) => {
  const bar = barNumber(step, phase);
  return bar > 0 ? `${bar}小節目` : `${1 - bar}つ前の小節`;
};

/** 小節の線で数えた長さ。半端なら、拍とマスも付ける。 */
export function lengthName(length: Length): string {
  const steps = patternSteps(length);
  const parts = [[Math.floor(steps / STEPS_PER_BAR), "小節"], [Math.floor((steps % STEPS_PER_BAR) / STEPS_PER_BEAT), "拍"], [steps % STEPS_PER_BEAT, "マス"]] as const;
  return parts.filter(([count]) => count > 0).map(([count, unit]) => `${count}${unit}`).join("と");
}
