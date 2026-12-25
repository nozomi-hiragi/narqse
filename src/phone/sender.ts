import { MAX_AGE_MS, MAX_HELD, MAX_RECENT, type Hit, type Message } from "./protocol";

/** 直近の叩きとして送り続ける時間。これより古いものは、遅れて鳴らさない。 */
const RECENT_MS = 250;
/** 変化のあと、抜けに備えて送り直す回数。 */
const REPEATS = 4;

/** at は触れた時刻。 */
type Touch = { id: number; value: number; at: number };

/** スマホ側。指の状態を持ち、変わるたびと一定の間隔で、今の状態を送る。 */
export function createSender(send: (message: Message) => void, now: () => number = () => performance.now()) {
  const held = new Map<string, Touch>();
  let taps: Touch[] = [];
  let drums: Touch[] = [];
  let mute = false;
  let seq = 0;
  let noteId = 0;
  let drumId = 0;
  let repeats = 0;

  function flush(): void {
    const time = now();
    const fresh = (list: Touch[]) => list.filter((item) => time - item.at < RECENT_MS).slice(-MAX_RECENT);
    const hit = ({ id, value, at }: Touch): Hit => [id, value, Math.min(MAX_AGE_MS, Math.max(0, Math.round(time - at)))];
    taps = fresh(taps);
    drums = fresh(drums);
    send({ t: "play", seq: ++seq, mute, held: [...held.values()].map(hit), taps: taps.map(hit), drums: drums.map(hit) });
  }

  function changed(): void {
    repeats = REPEATS;
    flush();
  }

  return {
    /** finger は指ごとの名前。同じ指が別の音へ移ったら、前の音は離れる。 */
    press(finger: string, note: number): void {
      if (held.get(finger)?.value === note) return;
      held.delete(finger);
      if (held.size < MAX_HELD) {
        const touch: Touch = { id: ++noteId, value: note, at: now() };
        held.set(finger, touch);
        taps.push(touch);
      }
      changed();
    },
    release(finger: string): void {
      if (held.delete(finger)) changed();
    },
    releaseAll(): void {
      held.clear();
      taps = [];
      changed();
    },
    drum(drum: number): void {
      drums.push({ id: ++drumId, value: drum, at: now() });
      changed();
    },
    /** PCで鳴らさないかどうか。次の知らせから伝える。 */
    setMute(next: boolean): void {
      mute = next;
    },
    /** SEND_INTERVAL_MSごとに呼ぶ。 */
    tick(): void {
      if (held.size === 0 && repeats === 0) return;
      if (repeats > 0) repeats--;
      flush();
    },
  };
}

export type Sender = ReturnType<typeof createSender>;
