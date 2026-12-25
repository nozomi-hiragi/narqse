import type { GuestLink } from "./link";
import { parseMessage, PING_INTERVAL_MS, SEND_INTERVAL_MS } from "./protocol";
import { createSender } from "./sender";

const CONNECT_TIMEOUT_MS = 60_000;

export interface GuestState {
  phase: "connecting" | "connected" | "closed";
  progress: number;
  rtt: number | null;
  /** PCで選んでいる音色の名前。まだ届いていなければ null。 */
  sound: string | null;
  kit: string | null;
  /** 曲のドラムの行。届くまで null（古い版のPCは送らない）。 */
  rows: number[] | null;
  message: string | null;
  diagnostics: string;
}

/** スマホ側。QRコードの中身でつなぎ、つながったら演奏を送る。 */
export function createGuest(createLink: () => GuestLink, onChange: (state: GuestState) => void) {
  let state: GuestState = { phase: "connecting", progress: 0, rtt: null, sound: null, kit: null, rows: null, message: null, diagnostics: "" };
  let link: GuestLink | undefined;
  const set = (patch: Partial<GuestState>) => {
    state = { ...state, ...patch };
    onChange(state);
  };
  const sender = createSender((message) => {
    if (state.phase === "connected") link?.send(JSON.stringify(message));
  });
  let timers: ReturnType<typeof setInterval>[] = [];
  const stop = (message: string) => {
    if (state.phase === "closed") return;
    timers.forEach(clearInterval);
    set({ phase: "closed", message, diagnostics: link?.diagnostics() ?? "" });
    link?.close();
  };
  const ping = () => link?.send(JSON.stringify({ t: "ping", at: performance.now(), rtt: state.rtt }));

  return {
    sender,
    async join(code: string): Promise<void> {
      try {
        const current = (link = createLink());
        const timeout = setTimeout(
          () => stop("つながりませんでした。PCの画面の「つながらないとき」にPCの住所を入れて、新しいQRコードを読んでください。"),
          CONNECT_TIMEOUT_MS,
        );
        const watcher = setInterval(() => set({ diagnostics: current.diagnostics() }), 1000);
        timers = [timeout, watcher];
        current.onOpen(() => {
          clearTimeout(timeout);
          clearInterval(watcher);
          timers.push(setInterval(() => sender.tick(), SEND_INTERVAL_MS), setInterval(ping, PING_INTERVAL_MS));
          set({ phase: "connected", message: null, diagnostics: "" });
          ping();
        });
        current.onClose(() =>
          stop(
            state.phase === "connected"
              ? "切れました。もう一度つなぐときは、PCで新しいQRコードを出して読んでください。"
              : "つながりませんでした。PCで新しいQRコードを出して読んでください。",
          ),
        );
        current.onMessage((data) => {
          const message = parseMessage(data);
          if (message?.t === "rows") set({ rows: message.drums });
          if (message?.t !== "pong") return;
          set({ rtt: Math.max(0, Math.round(performance.now() - message.at)), sound: message.sound, kit: message.kit });
        });
        await current.connect(code, (progress) => {
          if (state.phase === "connecting") set({ progress });
        });
      } catch (cause) {
        stop(cause instanceof Error ? cause.message : String(cause));
      }
    },
    close: () => stop("閉じました"),
  };
}
