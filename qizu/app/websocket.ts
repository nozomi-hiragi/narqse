// WebSocketの運び方。
import { TransportError, type TransportFactory } from "./transport";

export const DEFAULT_URL = "ws://127.0.0.1:47800/qizu";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** このPCの中への ws: だけを通す。それ以外はTransportErrorを投げる。 */
export function checkUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new TransportError("接続先の住所の形が正しくありません");
  }
  if (parsed.protocol !== "ws:") {
    throw new TransportError("接続先は ws: で始めてください");
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new TransportError("接続先は 127.0.0.1、localhost、[::1] だけ指定できます");
  }
  // 合言葉などがURLに混ざらないよう、付け足しは認めない。
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TransportError("接続先の住所に、ユーザー名、?、# は付けられません");
  }
  return parsed.href;
}

export const openWebSocket: TransportFactory = (url, events) => {
  const socket = new WebSocket(checkUrl(url));
  socket.onopen = () => events.onOpen();
  socket.onmessage = (event: MessageEvent<unknown>) => {
    if (typeof event.data === "string") events.onMessage(event.data);
    else events.onInvalid();
  };
  // errorのあとには必ずcloseが来るので、closeだけを見る。
  socket.onclose = () => events.onClose();
  return {
    send: (text) => socket.send(text),
    close: () => socket.close(),
  };
};
