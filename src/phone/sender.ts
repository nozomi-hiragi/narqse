import { MAX_HELD, MAX_RECENT, type Hit, type Message } from "./protocol";

/** 直近の叩きとして送り続ける時間。これより古いものは、遅れて鳴らさない。 */
const RECENT_MS = 250;
/** 変化のあと、抜けに備えて送り直す回数。 */
const REPEATS = 4;

type Recent = { hit: Hit; at: number };

/** スマホ側。指の状態を持ち、変わるたびと一定の間隔で、今の状態を送る。 */
export function createSender(send: (message: Message) => void, now: () => number = () => performance.now()) {
  const held = new Map<string, Hit>();
  let taps: Recent[] = [];
  let drums: Recent[] = [];
  let seq = 0;
  let noteId = 0;
  let drumId = 0;
  let repeats = 0;

  function flush(): void {
    const fresh = (list: Recent[]) => list.filter((item) => now() - item.at < RECENT_MS).slice(-MAX_RECENT);
    taps = fresh(taps);
    drums = fresh(drums);
    send({ t: "play", seq: ++seq, held: [...held.values()], taps: taps.map((i) => i.hit), drums: drums.map((i) => i.hit) });
  }

  function changed(): void {
    repeats = REPEATS;
    flush();
  }

  return {
    /** finger は指ごとの名前。同じ指が別の音へ移ったら、前の音は離れる。 */
    press(finger: string, note: number): void {
      if (held.get(finger)?.[1] === note) return;
      held.delete(finger);
      if (held.size < MAX_HELD) {
        const hit: Hit = [++noteId, note];
        held.set(finger, hit);
        taps.push({ hit, at: now() });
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
      drums.push({ hit: [++drumId, drum], at: now() });
      changed();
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
