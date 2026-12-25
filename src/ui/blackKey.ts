import { isBlackKey, type Pitch } from "../core/song";

/** 黒鍵の位置と幅。左にある白鍵との境目に置く。 */
export const blackStyle = (pitch: Pitch, shown: readonly Pitch[]) => {
  const whites = shown.filter((other) => !isBlackKey(other)).length;
  const left = shown.slice(0, shown.indexOf(pitch)).filter((other) => !isBlackKey(other)).length;
  return { left: `${(left / whites) * 100}%`, width: `${(100 / whites) * 0.66}%` };
};
