// 録音の流れ。マイクの許可 → カウント → 1周録る → 曲に付ける。
import type { TakeEngine } from "../audio/engine";
import type { History, Recorder, RecorderState } from "../core/types";
import type { RecordingLibrary } from "../storage/recordings";
import { attachRecording } from "./attach";
import { canUseMic, captureTake, closeMic, describeMicError, openMic } from "./mic";
import { sliceTake, type Chunk } from "./slice";

export function createRecorder({ engine, history, library }: {
  engine: TakeEngine;
  history: History;
  library: RecordingLibrary;
}): Recorder {
  const listeners = new Set<() => void>();
  let current: AbortController | undefined;
  let state: RecorderState = { phase: "idle", beat: 0, message: null, missing: false };

  function set(change: Partial<RecorderState>): void {
    const next = { ...state, ...change };
    const id = history.getSong().recording?.id;
    const missing = id !== undefined && library.status(id) === "missing";
    if (next.phase === state.phase && next.beat === state.beat && next.message === state.message && missing === state.missing) {
      return;
    }
    state = { ...next, missing };
    listeners.forEach((listener) => listener());
  }

  function refresh(): void {
    const id = history.getSong().recording?.id;
    if (id !== undefined && library.status(id) === "loading") void library.load(id);
    set({});
  }
  history.subscribe(refresh);
  library.subscribe(() => set({}));
  refresh();

  /** 1周分の音が届くまで待って、切り出して返す。中断されたら reject する。 */
  async function capture(stream: MediaStream, abort: AbortController) {
    const chunks: Chunk[] = [];
    const { take, start } = await captureTake({
      engine,
      stream,
      abort,
      what: "録音",
      onChunk: (chunk) => chunks.push(chunk),
      onBeat: (beat) => set({ phase: beat ? "countin" : "recording", beat }),
    });
    const sampleRate = take.ctx.sampleRate;
    return { take, sampleRate, samples: sliceTake(chunks, sampleRate, start, take.loopSeconds) };
  }

  async function start(): Promise<void> {
    if (current) return;
    if (!canUseMic()) {
      set({ message: "このブラウザでは録音できません" });
      return;
    }
    const abort = new AbortController();
    current = abort;
    let stream: MediaStream | undefined;
    set({ phase: "preparing", beat: 0, message: null });
    try {
      engine.stop();
      // 許可の画面を待つと操作の扱いが切れるので、先に音を出せる状態にする。
      engine.unlock();
      stream = await openMic();
      abort.signal.throwIfAborted();
      const { take, samples, sampleRate } = await capture(stream, abort);
      // ここからは取り消さない。再生を止める合図で中断しないように、監視は外れている。
      engine.stop();
      set({ phase: "saving" });
      const id = crypto.randomUUID();
      let message: string | null = null;
      await library.save(id, { sampleRate, samples }).catch(() => {
        message = "録音を保存できませんでした。このまま聞けますが、再読み込みすると消えます";
      });
      const attached = attachRecording(history, {
        id,
        durationSec: samples.length / sampleRate,
        tempo: take.tempo,
        pattern: take.pattern,
      });
      if (!attached) message = "録っている間にパターンが消えたため、録音は付けませんでした";
      if (current === abort) set({ message });
    } catch (cause) {
      // やめたときは、cancel() が画面を戻し終えている。
      if (current === abort) {
        engine.stop();
        set({ message: describeMicError(abort.signal.aborted ? abort.signal.reason : cause, "録音") });
      }
    } finally {
      closeMic(stream);
      if (current === abort) {
        current = undefined;
        set({ phase: "idle", beat: 0 });
      }
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start,
    cancel() {
      const abort = current;
      if (!abort || state.phase === "saving") return;
      current = undefined;
      const playing = state.phase !== "preparing";
      abort.abort(new Error("録音をやめました"));
      if (playing) engine.stop();
      set({ phase: "idle", beat: 0, message: null });
    },
  };
}
