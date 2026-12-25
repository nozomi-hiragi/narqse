// 録った生の音から、曲の1周分を切り出す計算。

/** Workletから届くひとかたまり。frame は AudioContext の先頭から数えたサンプル番号。 */
export interface Chunk {
  readonly frame: number;
  readonly samples: Float32Array;
}

/** これより大きい値は、ブラウザの報告がおかしいとみなす。 */
const MAX_LATENCY_SEC = 0.5;

/**
 * 曲の時刻から、マイクの音がContextに届くまでの遅れ。
 * 利用者は出力の遅れの分だけ後に曲を聞き、声は入力の遅れの分だけ後に届く。
 */
export function roundTripSeconds(outputLatency?: number, baseLatency?: number, inputLatency?: number): number {
  const total = (outputLatency || baseLatency || 0) + (inputLatency || 0);
  return Number.isFinite(total) ? Math.min(MAX_LATENCY_SEC, Math.max(0, total)) : 0;
}

/** startSec（Contextの時刻）から durationSec 分を取り出す。届いていない所は無音。 */
export function sliceTake(
  chunks: readonly Chunk[],
  sampleRate: number,
  startSec: number,
  durationSec: number,
): Float32Array<ArrayBuffer> {
  const first = Math.round(startSec * sampleRate);
  const out = new Float32Array(Math.round(durationSec * sampleRate));
  for (const { frame, samples } of chunks) {
    const from = Math.max(0, first - frame);
    const to = Math.min(samples.length, first + out.length - frame);
    if (to > from) out.set(samples.subarray(from, to), frame + from - first);
  }
  return out;
}
