// 音程モードのマイク。つけている間、高さを調べ続ける。声そのものは残さない。
import type { TakeEngine } from "../audio/engine";
import { canUseMic, closeMic, connectMic, describeMicError, openMic } from "../recording/mic";
import type { Chunk } from "../recording/slice";
import { createPitchDetector } from "./detector";
import type { PitchFrame } from "./model";
import { trackPitch } from "./steady";

/** 覚えておくフレームの長さ。 */
const KEEP_SEC = 3;
/** 電話の着信などで音が届かなくなったら、あきらめる。 */
const SILENCE_MS = 3000;
/** 再生を止めてから、余韻がマイクに届き終わるまで。 */
const RESUME_MS = 700;

export interface PitchState {
  readonly phase: "off" | "preparing" | "on";
  /** 利用者に伝える、日本語の失敗。 */
  readonly message: string | null;
  /** 拾った高さ（MIDI番号の半音）。声が途切れても最後の値を残す。まだ何も拾っていなければnull。 */
  readonly note: number | null;
  /** 今も拾っている。 */
  readonly live: boolean;
}

export type PitchListener = ReturnType<typeof createPitchListener>;

export function createPitchListener({ engine }: { engine: Pick<TakeEngine, "unlock"> }) {
  const listeners = new Set<() => void>();
  const off: PitchState = { phase: "off", message: null, note: null, live: false };
  let state = off;
  /** 開いている間の後始末。閉じていればnull。 */
  let cleanups: (() => void)[] | null = null;
  /** この時刻までに拾った高さは使わない。 */
  let deafUntil = 0;
  /** 曲を鳴らしている間など、拾わずに休んでいる。 */
  let resting = false;
  /** 休んだあと、この時刻からまた拾う。ignore で短くならないように、deafUntil とは分ける。 */
  let restedUntil = 0;

  function set(change: Partial<PitchState>): void {
    const next = { ...state, ...change };
    if ((Object.keys(next) as (keyof PitchState)[]).every((key) => next[key] === state[key])) return;
    state = next;
    listeners.forEach((listener) => listener());
  }

  function stop(message: string | null = null): void {
    for (const cleanup of cleanups?.reverse() ?? []) cleanup();
    cleanups = null;
    set({ ...off, message });
  }

  /** タップの処理の中で直接呼ぶ（iPhoneは、操作の中でしか音を扱えない）。 */
  async function start(): Promise<void> {
    if (cleanups) return;
    if (!canUseMic()) {
      set({ message: "このブラウザではマイクを使えません" });
      return;
    }
    const mine: (() => void)[] = [];
    cleanups = mine;
    set({ ...off, phase: "preparing" });
    try {
      const ctx = engine.unlock();
      const stream = await openMic();
      // 待つ間に止められたら、開いたマイクを閉じる
      if (cleanups !== mine) return closeMic(stream);
      mine.push(() => closeMic(stream));
      const mic = await connectMic(ctx, stream);
      if (cleanups !== mine) return mic.close();
      mine.push(mic.close);

      let frames: PitchFrame[] = [];
      let fresh = false;
      let heardAt = performance.now();
      const detector = createPitchDetector(ctx.sampleRate, ({ sample, midi, clarity, level }) => {
        if (resting || performance.now() < Math.max(deafUntil, restedUntil)) return;
        frames.push({ time: sample / ctx.sampleRate, midi, clarity, level });
        fresh = true;
      });
      mic.port.onmessage = ({ data }: MessageEvent<Chunk>) => {
        heardAt = performance.now();
        detector.push(data);
        if (!fresh) return;
        fresh = false;
        const now = frames.at(-1)!.time;
        if (frames[0]!.time < now - KEEP_SEC - 1) frames = frames.filter((f) => f.time >= now - KEEP_SEC);
        set(trackPitch(state.note, frames, now));
      };

      const lost = () => stop("マイクの音が届かなくなったので、音程モードを切りました");
      stream.getAudioTracks()[0]?.addEventListener("ended", lost);
      const timer = setInterval(() => {
        if (performance.now() - heardAt > SILENCE_MS) lost();
      }, 500);
      const onHidden = () => {
        if (document.hidden) stop("画面が隠れたので、音程モードを切りました");
      };
      document.addEventListener("visibilitychange", onHidden);
      mine.push(() => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", onHidden);
      });
      set({ phase: "on" });
    } catch (cause) {
      if (cleanups === mine) stop(describeMicError(cause, "聞き取り"));
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start,
    stop: () => stop(),
    /** アプリが鳴らす音をスピーカーから拾って光らないように、ms の間だけ聞き流す。光っている高さはそのまま。 */
    ignore(ms: number) {
      deafUntil = performance.now() + ms;
    },
    /** 曲を再生している間、高さを拾うのを休む。マイクは開いたままで、やめると少し待ってからまた拾う。 */
    rest(on: boolean) {
      if (resting === on) return;
      resting = on;
      if (on) set({ live: false });
      else restedUntil = performance.now() + RESUME_MS;
    },
    /** 出した失敗の説明を消す。 */
    dismiss: () => set({ message: null }),
  };
}
