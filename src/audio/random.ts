/**
 * 0以上1未満の乱数（mulberry32）。同じ種なら同じ並びになる。
 * 音の合成では Math.random を使わず、再生と書き出しで同じ音にする。
 */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
