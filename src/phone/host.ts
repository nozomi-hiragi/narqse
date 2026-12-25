import { RetryError, type HostLink } from "./link";
import { parseMessage } from "./protocol";
import { createLimiter, createReceiver, type How } from "./receiver";

const CONNECT_TIMEOUT_MS = 15_000;
const TICK_MS = 25;
/** QRコードはこの時間で作り直す。 */
export const QR_LIFETIME_MS = 5 * 60_000;
export const NETWORK_HELP =
  "つながりませんでした。スマホとPCが同じWi-Fiにつながっているか確かめてください。それでもだめなら、下の「つながらないとき」にPCの住所を入れてください。";

/** スマホの演奏を受け取る側の、音の出口。 */
export interface PhoneInput {
  press(id: number, note: number, how: How): void;
  release(id: number): void;
  drum(drum: number, how: How): void;
  /** PCで選んでいる音色の名前。スマホで鳴らすときに合わせる。 */
  sounds(): { sound: string; kit: string };
  /** 曲のドラムの行。上から順の、ドラムの番号。 */
  rows(): number[];
}

export interface HostState {
  phase: "off" | "preparing" | "offer" | "connecting" | "connected" | "closed";
  /** QRコードに入れる文字列。 */
  offer: string | null;
  /** つないでいる途中の進み具合（0〜1）。 */
  progress: number;
  rtt: number | null;
  message: string | null;
  diagnostics: string;
}

const OFF: HostState = { phase: "off", offer: null, progress: 0, rtt: null, message: null, diagnostics: "" };

export interface HostDeps {
  createLink(): HostLink;
  input: PhoneInput;
  now?(): number;
}

/** PC側。QRコード1回分の接続を管理する。つながるのは1台だけで、つながったらそのQRコードは無効。 */
export function createHost({ createLink, input, now = () => performance.now() }: HostDeps) {
  let state = OFF;
  let dispose: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<HostState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  function stop(patch: Partial<HostState> = {}): void {
    const current = dispose;
    dispose = undefined;
    current?.();
    set({ ...OFF, ...patch });
  }

  async function start(message: string | null = null): Promise<void> {
    stop({ phase: "preparing", message });
    let link: HostLink;
    try {
      link = createLink();
    } catch {
      stop({ phase: "closed", message: "このブラウザはWebRTCに対応していません" });
      return;
    }
    const receiver = createReceiver({ press: input.press, release: input.release, drum: input.drum, rtt: () => state.rtt, now });
    const allow = createLimiter(200, 100, now);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    const watcher = setInterval(() => set({ diagnostics: link.diagnostics() }), 1000);
    const release = () => {
      clearTimeout(timeout);
      clearInterval(ticker);
      clearInterval(watcher);
      receiver.releaseAll();
      link.close();
    };
    dispose = release;
    const alive = () => dispose === release;
    // 閉じる前の状態を残す
    const fail = (reason: string) => stop({ phase: "closed", message: reason, diagnostics: link.diagnostics() });

    link.onOpen(() => {
      if (!alive()) return;
      clearTimeout(timeout);
      clearInterval(watcher);
      ticker = setInterval(() => receiver.tick(), TICK_MS);
      set({ phase: "connected", offer: null, message: null, diagnostics: "" });
    });
    link.onClose(() => {
      if (alive()) fail(state.phase === "connected" ? "スマホとの接続が切れました" : NETWORK_HELP);
    });
    link.onMessage((data) => {
      if (!alive() || state.phase !== "connected" || !allow()) return;
      const received = parseMessage(data);
      if (received?.t === "play") receiver.handle(received);
      else if (received?.t === "ping") {
        link.send(JSON.stringify({ t: "pong", at: received.at, ...input.sounds() }));
        link.send(JSON.stringify({ t: "rows", drums: input.rows() }));
        if (received.rtt !== null) set({ rtt: Math.round(received.rtt) });
      }
    });

    try {
      const offer = await link.prepare();
      if (!alive()) return;
      set({ phase: "offer", offer, diagnostics: link.diagnostics() });
      timeout = setTimeout(() => void start("時間がたったので、QRコードを作り直しました。"), QR_LIFETIME_MS);
      await link.connect((progress) => {
        if (!alive() || state.phase === "connected") return;
        clearTimeout(timeout);
        set({ phase: "connecting", progress });
      });
      if (!alive() || (state.phase as HostState["phase"]) === "connected") return;
      clearTimeout(timeout);
      timeout = setTimeout(() => fail(NETWORK_HELP), CONNECT_TIMEOUT_MS);
    } catch (cause) {
      if (!alive()) return;
      if (cause instanceof RetryError) void start(cause.message);
      else fail(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return {
    start: () => start(),
    stop: () => stop(),
    disconnect: () => stop({ phase: "closed", message: "切断しました" }),
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
