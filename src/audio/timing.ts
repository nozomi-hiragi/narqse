import { PITCHES, pitchMidi, STEPS_PER_BEAT, type Pitch } from "../core/song";

export const TICK_MS = 25;
export const LOOKAHEAD_SEC = 0.15;
/** この程度の遅れなら、飛ばさずにすぐ鳴らす。 */
export const LATE_TOLERANCE_SEC = 0.02;

/** 次に予約するステップと、その時刻（AudioContext.currentTimeの秒）。 */
export interface ScheduledStep {
  readonly step: number;
  readonly time: number;
}

export function stepSeconds(tempo: number): number {
  return 60 / tempo / STEPS_PER_BEAT;
}

/** 並びの中の位置（index番目のパターンの step）と、その時刻。 */
export interface SongPosition extends ScheduledStep {
  readonly index: number;
}

/**
 * now + lookahead より前のステップを取り出す。lengths は、並びの各パターンのステップ数。
 * ループやパターンの継ぎ目でも時刻は足し続けるだけなのでずれない。
 * 予約が遅れて過ぎてしまったステップは、拍の位置を保ったまま飛ばす。
 */
export function planSongSteps(
  cursor: SongPosition,
  now: number,
  tempo: number,
  lengths: readonly number[],
  lookahead = LOOKAHEAD_SEC,
): { steps: SongPosition[]; next: SongPosition } {
  const duration = stepSeconds(tempo);
  const late = now - LATE_TOLERANCE_SEC - cursor.time;
  const skipped = late > 0 ? Math.ceil(late / duration) : 0;
  // 並びやパターンが短くなっていたら、収まる位置にする
  let index = cursor.index % lengths.length;
  let step = cursor.step % lengths[index]!;
  const advance = () => {
    if (++step < lengths[index]!) return;
    step = 0;
    index = (index + 1) % lengths.length;
  };
  const total = lengths.reduce((sum, length) => sum + length, 0);
  for (let i = skipped % total; i > 0; i--) advance();
  let time = cursor.time + skipped * duration;

  const steps: SongPosition[] = [];
  while (time < now + lookahead) {
    steps.push({ index, step, time });
    advance();
    time += duration;
  }
  return { steps, next: { index, step, time } };
}

/** パターン1つをくり返すときの planSongSteps。 */
export function planSteps(
  cursor: ScheduledStep,
  now: number,
  tempo: number,
  totalSteps: number,
  lookahead = LOOKAHEAD_SEC,
): { steps: ScheduledStep[]; next: ScheduledStep } {
  const { steps, next } = planSongSteps({ ...cursor, index: 0 }, now, tempo, [totalSteps], lookahead);
  const plain = ({ step, time }: SongPosition): ScheduledStep => ({ step, time });
  return { steps: steps.map(plain), next: plain(next) };
}

/** 予約済みの列（時刻順）から、nowに聞こえているものより古い要素を取り除く。 */
export function dropPassed(queue: ScheduledStep[], now: number): void {
  let passed = 0;
  while (passed + 1 < queue.length && queue[passed + 1]!.time <= now) passed++;
  queue.splice(0, passed);
}

/** nowに聞こえているステップ。まだ最初の音の前ならnull。 */
export function audibleStep(queue: ScheduledStep[], now: number): number | null {
  dropPassed(queue, now);
  const first = queue[0];
  return first && first.time <= now ? first.step : null;
}

/** nowに聞こえている位置を小数のステップで返す。 */
export function audiblePosition(queue: ScheduledStep[], now: number, tempo: number): number | null {
  dropPassed(queue, now);
  const first = queue[0];
  if (!first || first.time > now) return null;
  // 次の予約が遅れても、次のマスの頭までは進めない。
  return first.step + Math.min(0.999, (now - first.time) / stepSeconds(tempo));
}

export function pitchFrequency(pitch: Pitch): number {
  // A4（MIDIの69） = 440Hz
  return 440 * 2 ** ((pitchMidi(pitch) - 69) / 12);
}

export const PITCH_FREQUENCIES = Object.fromEntries(
  PITCHES.map((pitch) => [pitch, pitchFrequency(pitch)]),
) as Record<Pitch, number>;
