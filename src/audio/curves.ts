/** 音の強さを変える曲線。WaveShaperに渡す。入力は-1〜1で、外側は端の値になる。 */

/** 曲線の点の数。真ん中が0になるように奇数にする。 */
const POINTS = 8193;

export function curve(shape: (x: number) => number, points = POINTS): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: points }, (_, i) => shape((2 * i) / (points - 1) - 1));
}

/** 迫力の曲線。amount が大きいほど、小さい音まで持ち上がって太くなる。level は仕上がりの大きさ。 */
export function driveCurve(amount: number, level: number): Float32Array<ArrayBuffer> {
  return curve((x) => level * Math.tanh(amount * x));
}

/** ここまではそのまま通す大きさ。 */
export const LIMIT_KNEE = 0.8;
/** 出口でこれより大きくはならない。 */
export const LIMIT_CEILING = 0.97;
/** 曲線の端が表す入力の大きさ。前のGainで割ってから渡す。 */
export const LIMIT_RANGE = 8;

/** 音割れ防止の曲線。大きすぎる所だけを、角を立てずに丸める。 */
export function limitCurve(): Float32Array<ArrayBuffer> {
  const room = LIMIT_CEILING - LIMIT_KNEE;
  return curve((x) => {
    const level = Math.abs(x) * LIMIT_RANGE;
    if (level <= LIMIT_KNEE) return x * LIMIT_RANGE;
    return Math.sign(x) * (LIMIT_KNEE + room * Math.tanh((level - LIMIT_KNEE) / room));
  });
}
