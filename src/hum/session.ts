// 鼻歌の聞き取りの流れ。マイクの許可 → カウント → 1周歌う → 音に分ける。声そのものは残さない。
import type { TakeEngine } from "../audio/engine";
import { stepSeconds } from "../audio/timing";
import type { PatternId } from "../core/song";
import { canUseMic, captureTake, closeMic, describeMicError, openMic } from "../recording/mic";
import { createPitchDetector } from "./detector";
import type { PitchFrame, SungNote } from "./model";
import { findNotes } from "./segment";

/** 歌う間の音の出し方。count はカウントだけ、song は曲も流す。 */
export const HUM_SOUNDS = ["count", "silent", "song"] as const;
export type HumSound = (typeof HUM_SOUNDS)[number];

/** 1周の終わりの音まで調べられるように、余分に受け取る秒数。 */
const TAIL_SEC = 0.1;

/** 歌い終わった結果。tempo などは、歌ったときのもの。 */
export interface HumResult {
  readonly sung: readonly SungNote[];
  readonly tempo: number;
  readonly totalSteps: number;
  readonly pattern: PatternId;
}

export type HumState =
  | { readonly phase: "idle"; readonly message: string | null }
  | { readonly phase: "preparing" }
  | { readonly phase: "countin"; readonly beat: number }
  | { readonly phase: "singing" }
  | { readonly phase: "done"; readonly result: HumResult };

/** 歌っている間に、画面が毎フレーム読むもの。 */
export interface HumLive {
  /** 歌い始めからの秒。カウント中は負。 */
  readonly time: number;
  readonly loopSeconds: number;
  readonly tempo: number;
  readonly frames: readonly PitchFrame[];
}

export type HumSession = ReturnType<typeof createHumSession>;

export function createHumSession({ engine }: { engine: TakeEngine }) {
  const listeners = new Set<() => void>();
  let state: HumState = { phase: "idle", message: null };
  let current: { abort: AbortController; finish: AbortController } | undefined;
  let live: (() => HumLive) | null = null;

  function set(next: HumState): void {
    const same = next.phase === state.phase && (next.phase !== "countin" || (state.phase === "countin" && state.beat === next.beat));
    if (same && next.phase !== "idle" && next.phase !== "done") return;
    state = next;
    listeners.forEach((listener) => listener());
  }

  async function start({ sound }: { sound: HumSound }): Promise<void> {
    if (current) return;
    if (!canUseMic()) {
      set({ phase: "idle", message: "このブラウザではマイクを使えません" });
      return;
    }
    const run = { abort: new AbortController(), finish: new AbortController() };
    const { abort, finish } = run;
    current = run;
    let stream: MediaStream | undefined;
    // 前に歌った線を残さない
    live = null;
    set({ phase: "preparing" });
    try {
      engine.stop();
      // 許可の画面を待つと操作の扱いが切れるので、先に音を出せる状態にする。
      engine.unlock();
      stream = await openMic();
      abort.signal.throwIfAborted();

      const frames: PitchFrame[] = [];
      let detector: ReturnType<typeof createPitchDetector> | undefined;
      const { take } = await captureTake({
        engine,
        stream,
        abort,
        what: "聞き取り",
        options: { song: sound === "song", count: sound !== "silent" },
        extraSec: TAIL_SEC,
        finish: finish.signal,
        onStart({ ctx, songStart, loopSeconds, tempo }, zero) {
          detector = createPitchDetector(ctx.sampleRate, ({ sample, midi, clarity, level }) => {
            const time = sample / ctx.sampleRate - zero;
            if (time < loopSeconds) frames.push({ time, midi, clarity, level });
          });
          // 画面の拍は、聞こえる音に合わせる
          live = () => ({
            time: ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) - songStart,
            loopSeconds,
            tempo,
            frames,
          });
        },
        onChunk: (chunk) => detector?.push(chunk),
        onBeat: (beat) => set(beat ? { phase: "countin", beat } : { phase: "singing" }),
      });
      if (current !== run) return;
      current = undefined;
      closeMic(stream);
      engine.stop();
      const sung = findNotes(frames);
      const totalSteps = Math.round(take.loopSeconds / stepSeconds(take.tempo));
      set(
        sung.length > 0
          ? { phase: "done", result: { sung, tempo: take.tempo, totalSteps, pattern: take.pattern } }
          : { phase: "idle", message: "歌が聞き取れませんでした。マイクにもう少し近づいて、大きめに歌ってください" },
      );
    } catch (cause) {
      // やめたときは、cancel() が画面を戻し終えている。
      if (current === run) {
        current = undefined;
        engine.stop();
        set({ phase: "idle", message: describeMicError(abort.signal.aborted ? abort.signal.reason : cause, "聞き取り") });
      }
    } finally {
      closeMic(stream);
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    live: () => live?.() ?? null,
    start,
    /** 歌を途中で切り上げて、そこまでを音にする。 */
    finish() {
      if (state.phase === "singing") current?.finish.abort();
    },
    /** マイクと再生を止めて、最初に戻す。 */
    cancel() {
      const run = current;
      current = undefined;
      live = null;
      if (run) {
        const playing = state.phase !== "preparing";
        run.abort.abort(new Error("聞き取りをやめました"));
        if (playing) engine.stop();
      }
      set({ phase: "idle", message: null });
    },
  };
}
