// 生の音から、約10ミリ秒ごとの高さと大きさを取り出す（YIN）。
import type { Chunk } from "../recording/slice";

export interface DetectedFrame {
  /** 窓の真ん中の、入力のサンプル番号。 */
  readonly sample: number;
  readonly midi: number | null;
  readonly clarity: number;
  readonly level: number;
}

const TARGET_RATE = 16000;
const MIN_HZ = 70;
const MAX_HZ = 1000;
const WINDOW_SEC = 0.032;
const HOP_SEC = 0.01;
/** 大きさは短い窓で測り、「タタタ」の切れ目をつぶさない。 */
const LEVEL_SEC = 0.02;
const HIGHPASS_HZ = 60;
const THRESHOLD = 0.2;

/** 間引く前の低域通過フィルタ（ハン窓を掛けたsinc）。 */
function lowpass(factor: number): Float64Array {
  if (factor === 1) return Float64Array.of(1);
  const half = 8 * factor;
  const taps = Float64Array.from({ length: 2 * half + 1 }, (_, i) => {
    const x = ((i - half) * 0.9 * Math.PI) / factor;
    const window = 0.5 + 0.5 * Math.cos((Math.PI * (i - half)) / (half + 1));
    return (x === 0 ? 1 : Math.sin(x) / x) * window;
  });
  const sum = taps.reduce((a, b) => a + b, 0);
  return taps.map((tap) => tap / sum);
}

export function createPitchDetector(sampleRate: number, onFrame: (f: DetectedFrame) => void): { push(chunk: Chunk): void } {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const rate = sampleRate / factor;
  const taps = lowpass(factor);
  const count = taps.length;
  const delay = (count - 1) / 2;
  const width = 4 * Math.round((WINDOW_SEC * rate) / 4);
  const maxLag = Math.ceil(rate / MIN_HZ);
  const minLag = Math.floor(rate / MAX_HZ);
  const size = width + maxLag;
  const hop = Math.round(HOP_SEC * rate);
  const levelWidth = Math.round(LEVEL_SEC * rate);

  // 2次のハイパス。直流と、机や風の低い音を除く。
  const w = (2 * Math.PI * HIGHPASS_HZ) / rate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const b = (1 + Math.cos(w)) / 2 / (1 + alpha);
  const a1 = (-2 * Math.cos(w)) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);

  // 同じ値を2か所に書き、折り返しを気にせず続けて読めるようにする。
  const history = new Float64Array(2 * count);
  const buffer = new Float64Array(size);
  const diff = new Float64Array(maxLag + 2);
  let next: number | null = null;
  let at = 0;
  let phase = 0;
  let filled = 0;
  /** buffer の先頭の、入力のサンプル番号。 */
  let origin = 0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;

  function reset(frame: number): void {
    history.fill(0);
    at = phase = filled = x1 = x2 = y1 = y2 = 0;
    origin = frame - delay;
  }

  /** 累積平均で割った差。tau がどれでも、比べる範囲の真ん中は buffer の真ん中。 */
  function difference(tau: number): number {
    const from = (size - width - tau) >> 1;
    let a = 0, b = 0, c = 0, d = 0;
    // 一番重い所なので、4つずつまとめて足す（width は4の倍数）。
    for (let i = from, j = from + tau, end = from + width; i < end; i += 4, j += 4) {
      const p = buffer[i]! - buffer[j]!;
      const q = buffer[i + 1]! - buffer[j + 1]!;
      const r = buffer[i + 2]! - buffer[j + 2]!;
      const s = buffer[i + 3]! - buffer[j + 3]!;
      a += p * p;
      b += q * q;
      c += r * r;
      d += s * s;
    }
    return a + b + c + d;
  }

  function analyze(): void {
    let power = 0;
    const first = (size - levelWidth) >> 1;
    for (let i = first; i < first + levelWidth; i++) power += buffer[i]! * buffer[i]!;

    let total = 0;
    let best = 1;
    let found = 0;
    for (let tau = 1; tau <= maxLag + 1 && tau < size - width; tau++) {
      const raw = difference(tau);
      total += raw;
      const value = total > 0 ? (raw * tau) / total : 1;
      diff[tau] = value;
      if (tau < minLag) continue;
      // 閾値を下回った最初の谷の底まで進んだら、残りは計算しない。
      if (found && value >= diff[found]!) break;
      if (found || (value < THRESHOLD && tau <= maxLag)) found = tau;
      if (value < best) best = value;
    }

    let midi: number | null = null;
    if (found) {
      const left = diff[found - 1]!;
      const mid = diff[found]!;
      const right = diff[found + 1] ?? mid;
      const curve = left - 2 * mid + right;
      const shift = curve > 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / 2 / curve)) : 0;
      midi = 69 + 12 * Math.log2(rate / (found + shift) / 440);
    }
    onFrame({
      sample: Math.round(origin + (size / 2) * factor),
      midi,
      clarity: Math.max(0, Math.min(1, 1 - (found ? diff[found]! : best))),
      level: Math.sqrt(power / levelWidth),
    });
  }

  return {
    push({ frame, samples }) {
      if (frame !== next) reset(frame);
      next = frame + samples.length;
      for (let i = 0; i < samples.length; i++) {
        history[at] = history[at + count] = samples[i]!;
        at = (at + 1) % count;
        if (phase++ % factor !== 0) continue;
        let x = 0;
        for (let k = 0; k < count; k++) x += taps[k]! * history[at + k]!;
        const y = b * (x - 2 * x1 + x2) - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        buffer[filled++] = y;
        if (filled < size) continue;
        analyze();
        buffer.copyWithin(0, hop);
        filled -= hop;
        origin += hop * factor;
      }
    },
  };
}
