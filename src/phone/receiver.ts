import { SILENCE_TIMEOUT_MS, type Message } from "./protocol";

/** 抜けて届いた短い叩きを鳴らす長さ。 */
export const TAP_MS = 100;
/** 1秒あたりの、新しく鳴らせる数の上限と、まとめて鳴らせる数。 */
const STARTS_PER_SEC = 40;
const STARTS_BURST = 20;

export interface ReceiverDeps {
  press(id: number, note: number): void;
  release(id: number): void;
  drum(drum: number): void;
  now?(): number;
}

/** 回数の上限。超えた分は false を返す。 */
export function createLimiter(perSecond: number, burst: number, now: () => number) {
  let tokens = burst;
  let last = now();
  return (): boolean => {
    const time = now();
    tokens = Math.min(burst, tokens + ((time - last) / 1000) * perSecond);
    last = time;
    if (tokens < 1) return false;
    tokens--;
    return true;
  };
}

/** PC側。届いた「今の状態」と、鳴らしている音との差で press / release する。 */
export function createReceiver({ press, release, drum, now = () => performance.now() }: ReceiverDeps) {
  const held = new Set<number>();
  /** 抜けを補って短く鳴らしている音と、離す時刻。 */
  const tapping = new Map<number, number>();
  const allow = createLimiter(STARTS_PER_SEC, STARTS_BURST, now);
  let seq = 0;
  let lastNote = 0;
  let lastDrum = 0;
  let lastAt = 0;

  function end(id: number): void {
    held.delete(id);
    tapping.delete(id);
    release(id);
  }

  function releaseAll(): void {
    for (const id of [...held, ...tapping.keys()]) end(id);
  }

  return {
    handle(message: Extract<Message, { t: "play" }>): void {
      // 古いものと重複は捨てる
      if (message.seq <= seq) return;
      seq = message.seq;
      lastAt = now();
      const current = new Set(message.held.map(([id]) => id));
      for (const id of [...held]) if (!current.has(id)) end(id);
      for (const [id, note] of message.taps) {
        // まだ鳴らしていない叩きが、もう離れている（押した知らせが抜けた）
        if (id <= lastNote || current.has(id) || tapping.has(id) || !allow()) continue;
        tapping.set(id, now() + TAP_MS);
        press(id, note);
      }
      for (const [id, note] of message.held) {
        if (held.has(id) || !allow()) continue;
        held.add(id);
        press(id, note);
      }
      lastNote = Math.max(lastNote, ...message.held.map(([id]) => id), ...message.taps.map(([id]) => id));
      for (const [id, value] of message.drums) {
        if (id <= lastDrum) continue;
        lastDrum = id;
        if (allow()) drum(value);
      }
    },
    /** 短い間隔で呼ぶ。届かなくなった音と、短く鳴らした音を離す。 */
    tick(): void {
      for (const [id, until] of tapping) if (now() >= until) end(id);
      if (held.size > 0 && now() - lastAt > SILENCE_TIMEOUT_MS) releaseAll();
    },
    releaseAll,
  };
}
