// マイクの扱い。声の録音と、鼻歌の聞き取りで共通。
import type { Take, TakeEngine } from "../audio/engine";
import { BEATS_PER_BAR } from "../core/song";
// 小さいファイルでも data: URL にせず、別のファイルとして配る。
import workletUrl from "./capture-worklet.js?url&no-inline";
import { roundTripSeconds, type Chunk } from "./slice";

const POLL_MS = 50;
/** 1周が終わっても音が届かないときに、あきらめるまでの余分な時間。 */
const GIVE_UP_SEC = 3;
const loadedWorklets = new WeakMap<AudioContext, Promise<void>>();

export function canUseMic(): boolean {
  return Boolean(navigator.mediaDevices?.getUserMedia) && typeof AudioWorkletNode !== "undefined";
}

export function openMic(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
}

export function closeMic(stream: MediaStream | undefined): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

function loadWorklet(ctx: AudioContext): Promise<void> {
  let loaded = loadedWorklets.get(ctx);
  if (!loaded) {
    loaded = ctx.audioWorklet.addModule(workletUrl);
    loaded.catch(() => loadedWorklets.delete(ctx));
    loadedWorklets.set(ctx, loaded);
  }
  return loaded;
}

/** マイクの音をWorkletにつなぐ。音は port に届く。close で外す（マイクは止めない）。 */
export async function connectMic(ctx: AudioContext, stream: MediaStream): Promise<{ port: MessagePort; close(): void }> {
  await loadWorklet(ctx);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "narqse-capture", {
    channelCount: 1,
    channelCountMode: "explicit",
  });
  // 処理が回るように出口へつなぐ。Workletは何も出さないので、音は聞こえない。
  source.connect(node).connect(ctx.destination);
  return {
    port: node.port,
    close() {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
    },
  };
}

/**
 * カウントから曲の1周が終わるまで、マイクの音を onChunk に渡す。中断されたら reject する。
 * 返す start は、曲の先頭の声が届く時刻（Contextの秒）。
 */
export async function captureTake({ engine, stream, abort, what, options, extraSec = 0, finish, onStart, onChunk, onBeat }: {
  engine: TakeEngine;
  stream: MediaStream;
  abort: AbortController;
  /** 中断の説明に使う言葉。 */
  what: string;
  options?: Parameters<TakeEngine["startTake"]>[0];
  /** 1周のあとに、余分に受け取る秒数。 */
  extraSec?: number;
  /** 途中で切り上げる合図。そこまでで成功にする。 */
  finish?: AbortSignal;
  onStart?(take: Take, start: number): void;
  onChunk(chunk: Chunk): void;
  /** カウント中は1〜4、曲が始まったら0。 */
  onBeat(beat: number): void;
}): Promise<{ take: Take; start: number }> {
  const ctx = engine.unlock();
  const mic = await connectMic(ctx, stream);
  const cleanups: (() => void)[] = [mic.close];
  try {
    abort.signal.throwIfAborted();
    const take = await engine.startTake(options);
    // 待つ間にやめたときは、始まった再生も止める。
    if (abort.signal.aborted) engine.stop();
    abort.signal.throwIfAborted();

    const inputLatency = (stream.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined)?.latency;
    const start = take.songStart + roundTripSeconds(ctx.outputLatency, ctx.baseLatency, inputLatency);
    const endFrame = Math.round((start + take.loopSeconds + extraSec) * ctx.sampleRate);
    onStart?.(take, start);

    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(abort.signal.reason);
      abort.signal.addEventListener("abort", onAbort);
      const onFinish = () => resolve();
      finish?.addEventListener("abort", onFinish);
      const onHidden = () => {
        if (document.hidden) abort.abort(new Error(`画面が隠れたので${what}をやめました`));
      };
      document.addEventListener("visibilitychange", onHidden);
      const unsubscribe = engine.subscribe(() => {
        if (!engine.isPlaying()) abort.abort(new Error(`停止したので${what}をやめました`));
      });
      const timer = setInterval(() => {
        const now = ctx.currentTime;
        if (now > start + take.loopSeconds + GIVE_UP_SEC) {
          reject(new Error("マイクの音が届きませんでした"));
        } else if (now < take.songStart) {
          const beat = Math.floor(((now - take.countStart) / (take.songStart - take.countStart)) * BEATS_PER_BAR);
          onBeat(Math.max(0, beat) + 1);
        } else onBeat(0);
      }, POLL_MS);
      cleanups.push(() => {
        clearInterval(timer);
        unsubscribe();
        document.removeEventListener("visibilitychange", onHidden);
        abort.signal.removeEventListener("abort", onAbort);
        finish?.removeEventListener("abort", onFinish);
      });
      mic.port.onmessage = ({ data }: MessageEvent<Chunk>) => {
        onChunk(data);
        if (data.frame + data.samples.length >= endFrame) resolve();
      };
      onBeat(1);
    });
    return { take, start };
  } finally {
    for (const cleanup of cleanups.reverse()) cleanup();
  }
}

/** 利用者に見せる失敗の説明。what は「録音」のような言葉。 */
export function describeMicError(cause: unknown, what: string): string {
  const name = cause instanceof Error || cause instanceof DOMException ? cause.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "マイクが許可されていません。アドレス欄の近くの印か、サイトの設定でマイクを許可してください";
  }
  if (name === "NotFoundError") return "マイクが見つかりません";
  if (name === "NotReadableError") return "マイクを使えませんでした。ほかのアプリが使っていないか確かめてください";
  if (name === "CommandError" || (cause instanceof Error && cause.name === "Error")) return (cause as Error).message;
  return `${what}できませんでした（${cause instanceof Error ? cause.message : String(cause)}）`;
}
