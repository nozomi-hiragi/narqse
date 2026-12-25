// 録音の流れ。マイクの許可 → カウント → 1周録る → 曲に付ける。
import type { Take, TakeEngine } from "../audio/engine";
import { BEATS_PER_BAR } from "../core/song";
import type { History, Recorder, RecorderState } from "../core/types";
import type { RecordingLibrary } from "../storage/recordings";
import { attachRecording } from "./attach";
// 小さいファイルでも data: URL にせず、別のファイルとして配る。
import workletUrl from "./capture-worklet.js?url&no-inline";
import { roundTripSeconds, sliceTake, type Chunk } from "./slice";

const POLL_MS = 50;
/** 1周が終わっても音が届かないときに、あきらめるまでの余分な時間。 */
const GIVE_UP_SEC = 3;

export function createRecorder({ engine, history, library }: {
  engine: TakeEngine;
  history: History;
  library: RecordingLibrary;
}): Recorder {
  const listeners = new Set<() => void>();
  const loadedWorklets = new WeakMap<AudioContext, Promise<void>>();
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

  function loadWorklet(ctx: AudioContext): Promise<void> {
    let loaded = loadedWorklets.get(ctx);
    if (!loaded) {
      loaded = ctx.audioWorklet.addModule(workletUrl);
      loaded.catch(() => loadedWorklets.delete(ctx));
      loadedWorklets.set(ctx, loaded);
    }
    return loaded;
  }

  /** 1周分の音が届くまで待って、切り出して返す。中断されたら reject する。 */
  async function capture(stream: MediaStream, abort: AbortController): Promise<{ take: Take; samples: Float32Array<ArrayBuffer>; sampleRate: number }> {
    const ctx = engine.unlock();
    await loadWorklet(ctx);
    abort.signal.throwIfAborted();

    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "narqse-capture", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    // 処理が回るように出口へつなぐ。Workletは何も出さないので、音は聞こえない。
    source.connect(node).connect(ctx.destination);

    const cleanups: (() => void)[] = [
      () => {
        node.port.onmessage = null;
        source.disconnect();
        node.disconnect();
      },
    ];
    try {
      const chunks: Chunk[] = [];
      const take = await engine.startTake();
      // 待つ間にやめたときは、始まった再生も止める。
      if (abort.signal.aborted) engine.stop();
      abort.signal.throwIfAborted();

      const inputLatency = (stream.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined)?.latency;
      const start = take.songStart + roundTripSeconds(ctx.outputLatency, ctx.baseLatency, inputLatency);
      const endFrame = Math.round((start + take.loopSeconds) * ctx.sampleRate);

      await new Promise<void>((resolve, reject) => {
        const onAbort = () => reject(abort.signal.reason);
        abort.signal.addEventListener("abort", onAbort);
        const onHidden = () => {
          if (document.hidden) abort.abort(new Error("画面が隠れたので録音をやめました"));
        };
        document.addEventListener("visibilitychange", onHidden);
        const unsubscribe = engine.subscribe(() => {
          if (!engine.isPlaying()) abort.abort(new Error("停止したので録音をやめました"));
        });
        const timer = setInterval(() => {
          const now = ctx.currentTime;
          if (now > start + take.loopSeconds + GIVE_UP_SEC) {
            reject(new Error("マイクの音が届きませんでした"));
          } else if (now < take.songStart) {
            const beat = Math.floor(((now - take.countStart) / (take.songStart - take.countStart)) * BEATS_PER_BAR);
            set({ phase: "countin", beat: Math.max(0, beat) + 1 });
          } else set({ phase: "recording", beat: 0 });
        }, POLL_MS);
        cleanups.push(() => {
          clearInterval(timer);
          unsubscribe();
          document.removeEventListener("visibilitychange", onHidden);
          abort.signal.removeEventListener("abort", onAbort);
        });
        node.port.onmessage = ({ data }: MessageEvent<Chunk>) => {
          chunks.push(data);
          if (data.frame + data.samples.length >= endFrame) resolve();
        };
        set({ phase: "countin", beat: 1 });
      });
      return { take, sampleRate: ctx.sampleRate, samples: sliceTake(chunks, ctx.sampleRate, start, take.loopSeconds) };
    } finally {
      for (const cleanup of cleanups.reverse()) cleanup();
    }
  }

  function describe(cause: unknown): string {
    const name = cause instanceof Error || cause instanceof DOMException ? cause.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return "マイクが許可されていません。ブラウザの設定でマイクを許可してから、もう一度録音してください";
    }
    if (name === "NotFoundError") return "マイクが見つかりません";
    if (name === "NotReadableError") return "マイクを使えませんでした。ほかのアプリが使っていないか確かめてください";
    if (name === "CommandError" || (cause instanceof Error && cause.name === "Error")) return (cause as Error).message;
    return `録音できませんでした（${cause instanceof Error ? cause.message : String(cause)}）`;
  }

  async function start(): Promise<void> {
    if (current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") {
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
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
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
        set({ message: describe(abort.signal.aborted ? abort.signal.reason : cause) });
      }
    } finally {
      for (const track of stream?.getTracks() ?? []) track.stop();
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
