/**
 * 高くずらして鳴らすための波形。そのまま速く回すと、高すぎる倍音が折り返して濁った雑音になるので、
 * 1段ごとに倍音の上限を1オクターブ下げた波形を用意し、ずらす量に合わせて切り替える。
 */

type Samples = Float32Array<ArrayBuffer>;

/** 段の数。1段で1オクターブ高くできる。 */
export const LEVEL_COUNT = 4;
/** もとの波形に対する、段ごとの標本化周波数の割合。低い音しか残らない段は、細かさも減らす。 */
export const LEVEL_RATES = [1, 1 / 2, 1 / 4, 1 / 4] as const;

const REACH = 23;
/** 標本化周波数の1/4より上を落とすFIRの、真ん中から数えた奇数番目の係数（偶数番目は0）。 */
const HALF_BAND = Float32Array.from({ length: (REACH + 1) / 2 }, (_, i) => {
  const n = 2 * i + 1;
  const window = 0.42 + 0.5 * Math.cos((Math.PI * n) / (REACH + 1)) + 0.08 * Math.cos((2 * Math.PI * n) / (REACH + 1));
  return (Math.sin((Math.PI * n) / 2) / (Math.PI * n)) * window;
});

/** 使う標本の1/4より高い成分を落とす。step おきに計算し、spacing おきの標本を使う。時刻はずれない。 */
function lowpass(data: Samples, step: number, spacing: number): Samples {
  const out = new Float32Array(Math.ceil(data.length / step));
  const reach = REACH * spacing;
  for (let i = 0; i < out.length; i++) {
    const at = i * step;
    const inside = at >= reach && at + reach < data.length;
    let sum = 0.5 * data[at]!;
    for (let k = 0; k < HALF_BAND.length; k++) {
      const n = (2 * k + 1) * spacing;
      sum += HALF_BAND[k]! * (inside ? data[at - n]! + data[at + n]! : (data[at - n] ?? 0) + (data[at + n] ?? 0));
    }
    out[i] = sum;
  }
  return out;
}

/** 1段目から順の波形。標本化周波数は、もとの LEVEL_RATES 倍。 */
export function renderLevels(data: Samples): Samples[] {
  const first = lowpass(data, 1, 1);
  const second = lowpass(first, 2, 2);
  const third = lowpass(second, 2, 2);
  return [first, second, third, lowpass(third, 1, 2)];
}

/** octaves だけ高くしたときに、もとの波形（0）と各段（1〜）を混ぜる割合。合わせて1になる。 */
export function levelWeight(level: number, octaves: number): number {
  // 1段は1オクターブ分。次の段へは、折り返しが聞こえ始める前に移る
  const base = Math.floor(octaves - 0.1);
  const at = Math.max(0, base + Math.min(1, (octaves - 0.1 - base) / 0.35));
  return Math.max(0, 1 - Math.abs(Math.min(LEVEL_COUNT, at) - level));
}
