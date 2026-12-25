/**
 * 2台をつなぐ口（signaling）。画面や演奏の側は、この形だけを知っている。
 * つなぎ方を変えるときは、この形の別の実装に差し替える（今の実装は ufragLink.ts）。
 */
export interface Channel {
  send(text: string): void;
  onMessage(listener: (data: unknown) => void): void;
  onOpen(listener: () => void): void;
  /** つながらなかった、または切れた。1回だけ呼ぶ。 */
  onClose(listener: () => void): void;
  close(): void;
  /** つながらないときに利用者が伝える、短い診断。鍵、指紋、IPは入れない。 */
  diagnostics(): string;
}

export interface HostLink extends Channel {
  /** QRコードに入れる文字列を作る。 */
  prepare(): Promise<string>;
  /** スマホが読むのを待ち、相手の情報がそろったら終わる。onProgress は0〜1。 */
  connect(onProgress: (done: number) => void): Promise<void>;
}

export interface GuestLink extends Channel {
  connect(code: string, onProgress: (done: number) => void): Promise<void>;
}

/** 新しいQRコードでやり直せば直る失敗。 */
export class RetryError extends Error {}
