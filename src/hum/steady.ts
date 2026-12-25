// 鳴っている声や楽器の高さを、いま1つの半音に決める（音程モード）。
import type { PitchFrame } from "./model";
import { FLOOR } from "./segment";

const MIN_CLARITY = 0.8;
/** 直近は、タップの音や声の終わりの落ちが入るので使わない。 */
const SKIP_SEC = 0.03;
/** これより前で声が途切れていたら、今は拾えていない。 */
const SILENT_SEC = 0.15;
/** 安定した所を探すのは、最後の声からここまで前。 */
const SEARCH_SEC = 0.25;
const SHORT_SEC = 0.12;
/** 5.5Hzのビブラート1周期分。平均すると真ん中の高さになる。 */
const LONG_SEC = 0.18;
const STABLE = 0.8;
const UNSTABLE = 2.5;

const quantile = (sorted: readonly number[], q: number) => sorted[Math.round(q * (sorted.length - 1))]!;

/** 窓の中の高さの幅と平均。声が足りなければnull。 */
function measure(voiced: readonly PitchFrame[], end: number, seconds: number): { spread: number; mean: number } | null {
  const inside = voiced.filter((f) => f.time > end - seconds && f.time <= end).map((f) => f.midi!).sort((a, b) => a - b);
  if (inside.length === 0) return null;
  // 一瞬のオクターブ違いは、中央値から離れているので外れる
  const middle = quantile(inside, 0.5);
  const kept = inside.filter((midi) => Math.abs(midi - middle) < 6);
  if (kept.length < seconds * 75) return null;
  return {
    spread: quantile(kept, 0.9) - quantile(kept, 0.1),
    mean: kept.reduce((sum, midi) => sum + midi, 0) / kept.length,
  };
}

/** 今の高さ（小数のMIDI番号）。声がないか、揺れすぎていればnull。now は frames と同じ時計の秒。 */
export function steadyPitch(frames: readonly PitchFrame[], now: number): number | null {
  const levels = frames.map((f) => f.level).sort((a, b) => a - b);
  if (levels.length === 0) return null;
  const gate = Math.max(FLOOR, quantile(levels, 0.95) * 0.1);
  const voiced = frames.filter((f) => f.midi !== null && f.clarity >= MIN_CLARITY && f.level >= gate && f.time <= now - SKIP_SEC);
  const last = voiced.at(-1)?.time;
  if (last === undefined || now - SKIP_SEC - last > SILENT_SEC) return null;

  const ends = voiced.filter((f) => f.time >= last - SEARCH_SEC).map((f) => f.time).reverse();
  for (const end of ends) {
    const window = measure(voiced, end, SHORT_SEC);
    if (window && window.spread <= STABLE) return window.mean;
  }
  let best: { spread: number; mean: number } | null = null;
  for (const end of ends) {
    const window = measure(voiced, end, LONG_SEC);
    if (window && (!best || window.spread < best.spread)) best = window;
  }
  return best && best.spread <= UNSTABLE ? best.mean : null;
}

/** 境目でちらつかないよう、前の半音より0.2半音ぶん近くなってから移る（隣なら、約0.6半音離れたら）。 */
export function followPitch(previous: number | null, midi: number): number {
  const next = Math.round(midi);
  return previous === null || Math.abs(midi - previous) - Math.abs(midi - next) >= 0.2 ? next : previous;
}

/** 画面で光らせる半音。声が途切れている間は、最後の音を残して live を下ろす。 */
export function trackPitch(previous: number | null, frames: readonly PitchFrame[], now: number): { note: number | null; live: boolean } {
  const midi = steadyPitch(frames, now);
  return midi === null ? { note: previous, live: false } : { note: followPitch(previous, midi), live: true };
}
