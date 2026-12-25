// 運び方のインターフェース。中身（client.ts）はこの形だけを知る。

export interface TransportEvents {
  /** 送れるようになった。 */
  onOpen(): void;
  /** 文字列を1つ受け取った。 */
  onMessage(text: string): void;
  /** 文字列でないものが届いた。 */
  onInvalid(): void;
  /** 切れた。自分でclose()したあとにも呼ばれることがある。 */
  onClose(): void;
}

export interface Transport {
  send(text: string): void;
  close(): void;
}

/** 接続を始める。eventsは、この関数が戻ったあとに呼ぶ。 */
export type TransportFactory = (url: string, events: TransportEvents) => Transport;

/** 接続を始められない理由。messageは利用者に見せるので、住所や合言葉を入れない。 */
export class TransportError extends Error {
  override name = "TransportError";
}
