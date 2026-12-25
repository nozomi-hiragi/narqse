// qizu v2の中身（アプリ側）。運び方は外から渡す。仕様は ../SPEC.md。
import { TransportError, type Transport, type TransportFactory } from "./transport";

/** アプリが公開する命令。 */
export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
  execute(input: unknown): unknown | Promise<unknown>;
}

/** どの段階か。 */
export type Stage =
  | "input" // 住所と合言葉の確認
  | "open" // 接続を開く
  | "challenge" // helloを送り、コントローラーの証明を待つ・確かめる
  | "ready" // authを送り、readyを待つ
  | "session"; // 接続済み

export type ReasonCode =
  | "invalid_url"
  | "invalid_passphrase"
  | "unavailable"
  | "open_failed"
  | "closed"
  | "timeout"
  | "proof_mismatch"
  | "protocol_violation"
  | "too_large"
  | "by_user";

export type ClientState =
  | { readonly status: "idle" }
  | { readonly status: "connecting"; readonly stage: Stage }
  | { readonly status: "connected" }
  | {
      readonly status: "disconnected";
      readonly stage: Stage;
      readonly code: ReasonCode;
      readonly reason: string;
    };

export interface ClientOptions {
  /** helloに入れるアプリの名前。 */
  app: string;
  tools: readonly Tool[];
  transport: TransportFactory;
  /** helloからreadyまでの待ち時間。 */
  timeoutMs?: number;
  /** 接続を開く待ち時間。ブラウザが利用者に許可を聞いている時間も含むので、長くする。 */
  openTimeoutMs?: number;
}

export interface Client {
  connect(url: string, passphrase: string): void;
  disconnect(): void;
  getState(): ClientState;
  subscribe(listener: () => void): () => void;
  /** 命令の一覧を差し替える。接続済みなら全体を送り直す。 */
  setTools(tools: readonly Tool[]): void;
}

export const MAX_MESSAGE_BYTES = 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_OPEN_TIMEOUT_MS = 60_000;

// 16バイト以上のbase64url（=なし）は22文字以上になる。
const RANDOM_TEXT = /^[A-Za-z0-9_-]{22,}$/;
const ERROR_CODES = new Set(["unknown_tool", "invalid_input", "failed"]);
const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function computeProof(
  passphrase: string,
  role: "controller" | "app",
  endpoint: string,
  appNonce: string,
  controllerNonce: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const data = encoder.encode(`qizu2:${role}:${endpoint}:${appNonce}:${controllerNonce}`);
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, data)));
}

/** 長さが同じなら、どこが違っても同じ時間で比べる。 */
function sameProof(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function tooLarge(text: string): boolean {
  if (text.length > MAX_MESSAGE_BYTES) return true;
  if (text.length * 3 <= MAX_MESSAGE_BYTES) return false;
  return encoder.encode(text).length > MAX_MESSAGE_BYTES;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** codeを持つエラーだけ、文を外へ出す。それ以外の詳細は出さない。 */
function toError(thrown: unknown): { code: string; message: string } {
  const fallback = "命令を実行できませんでした";
  if (!isObject(thrown) && !(thrown instanceof Error)) return { code: "failed", message: fallback };
  const { code, message } = thrown as { code?: unknown; message?: unknown };
  if (typeof code !== "string" || !ERROR_CODES.has(code)) return { code: "failed", message: fallback };
  return { code, message: typeof message === "string" && message ? message : fallback };
}

interface Session {
  transport: Transport | null;
  passphrase: string;
  phase: "open" | "await_challenge" | "verifying" | "await_ready" | "connected";
  appNonce: string;
  callIds: Set<string>;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export function createClient(options: ClientOptions): Client {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const openTimeoutMs = options.openTimeoutMs ?? DEFAULT_OPEN_TIMEOUT_MS;
  const listeners = new Set<() => void>();
  let tools = options.tools;
  let state: ClientState = { status: "idle" };
  let current: Session | null = null;

  function setState(next: ClientState): void {
    state = next;
    for (const listener of [...listeners]) listener();
  }

  function stageOf(session: Session): Stage {
    switch (session.phase) {
      case "open":
        return "open";
      case "await_challenge":
      case "verifying":
        return "challenge";
      case "await_ready":
        return "ready";
      case "connected":
        return "session";
    }
  }

  function end(session: Session, code: ReasonCode, reason: string): void {
    if (current !== session) return;
    current = null;
    clearTimeout(session.timer);
    session.passphrase = "";
    try {
      session.transport?.close();
    } catch {
      // 閉じられなくても、切断として扱う。
    }
    setState({ status: "disconnected", stage: stageOf(session), code, reason });
  }

  const violate = (session: Session, what: string) =>
    end(session, "protocol_violation", `決まりに合わないメッセージが届いたので切りました（${what}）`);

  function startTimer(session: Session, ms: number, reason: string): void {
    clearTimeout(session.timer);
    session.timer = setTimeout(() => end(session, "timeout", reason), ms);
  }

  function sendText(session: Session, text: string): boolean {
    if (current !== session) return false;
    if (tooLarge(text)) {
      end(session, "too_large", "送るメッセージが1MiBを超えるので切りました");
      return false;
    }
    try {
      session.transport?.send(text);
      return true;
    } catch {
      end(session, "closed", "メッセージを送れなかったので切りました");
      return false;
    }
  }

  const send = (session: Session, message: object) => sendText(session, JSON.stringify(message));

  function sendTools(session: Session): boolean {
    let text: string;
    try {
      text = JSON.stringify({
        type: "tools",
        tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    } catch {
      end(session, "unavailable", "命令の一覧をJSONにできませんでした");
      return false;
    }
    return sendText(session, text);
  }

  function onOpen(session: Session): void {
    if (current !== session || session.phase !== "open") return;
    session.appNonce = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    session.phase = "await_challenge";
    startTimer(session, timeoutMs, "時間内に接続の手順が終わりませんでした");
    setState({ status: "connecting", stage: "challenge" });
    send(session, { type: "hello", version: 2, app: options.app, nonce: session.appNonce });
  }

  async function onChallenge(session: Session, nonce: string, proof: string): Promise<void> {
    session.phase = "verifying";
    const { passphrase, appNonce } = session;
    let expected: string;
    let own: string;
    try {
      const endpoint = session.transport!.endpoint;
      expected = await computeProof(passphrase, "controller", endpoint, appNonce, nonce);
      own = await computeProof(passphrase, "app", endpoint, appNonce, nonce);
    } catch {
      end(session, "unavailable", "このブラウザでは証明の計算ができません");
      return;
    }
    if (current !== session) return;
    if (!sameProof(expected, proof)) {
      end(
        session,
        "proof_mismatch",
        "コントローラーの証明が合いません。合言葉か接続先の住所が違うか、別のプログラムにつながっています",
      );
      return;
    }
    session.phase = "await_ready";
    setState({ status: "connecting", stage: "ready" });
    send(session, { type: "auth", proof: own });
  }

  async function onCall(session: Session, id: string, name: string, input: unknown): Promise<void> {
    const reply = (body: object) => JSON.stringify({ type: "result", id, ...body });
    const failure = (code: string, message: string) => reply({ ok: false, error: { code, message } });
    let text: string;
    const tool = tools.find((t) => t.name === name);
    if (!tool) {
      text = failure("unknown_tool", "その名前の命令はありません。toolsの一覧にある名前を使ってください");
    } else if (!isObject(input)) {
      text = failure("invalid_input", "inputはJSONオブジェクトにしてください。入力がない命令は {} です");
    } else {
      let value: unknown;
      try {
        value = await tool.execute(input);
        try {
          // 関数などはJSONで消えるので、valueがないときはnullにする。
          const json = JSON.stringify(value) as string | undefined;
          text = reply({ ok: true, value: json === undefined ? null : JSON.parse(json) });
        } catch {
          text = failure("failed", "命令は実行しましたが、結果をJSONにできませんでした");
        }
        if (tooLarge(text)) {
          text = failure("failed", "命令は実行しましたが、結果が大きすぎて返せません");
        }
      } catch (thrown) {
        const error = toError(thrown);
        text = failure(error.code, error.message);
        if (tooLarge(text)) text = failure(error.code, "命令を実行できませんでした");
      }
    }
    // 切れたあとや、つなぎ直したあとの接続には返さない。
    sendText(session, text);
  }

  function onMessage(session: Session, text: string): void {
    if (current !== session) return;
    if (tooLarge(text)) {
      end(session, "too_large", "1MiBを超えるメッセージが届いたので切りました");
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      violate(session, "JSONとして読めません");
      return;
    }
    if (!isObject(message) || typeof message.type !== "string") {
      violate(session, "typeを持つJSONオブジェクトではありません");
      return;
    }
    switch (message.type) {
      case "challenge": {
        if (session.phase !== "await_challenge") return violate(session, "順番違いのchallenge");
        const { nonce, proof } = message;
        if (typeof nonce !== "string" || !RANDOM_TEXT.test(nonce)) {
          return violate(session, "challengeのnonceがないか、形が違います");
        }
        if (typeof proof !== "string") return violate(session, "challengeのproofがありません");
        void onChallenge(session, nonce, proof);
        return;
      }
      case "ready": {
        if (session.phase !== "await_ready") return violate(session, "順番違いのready");
        clearTimeout(session.timer);
        session.phase = "connected";
        session.passphrase = "";
        if (sendTools(session)) setState({ status: "connected" });
        return;
      }
      case "call": {
        if (session.phase !== "connected") return violate(session, "readyより前のcall");
        const { id, name } = message;
        if (typeof id !== "string" || typeof name !== "string" || !("input" in message)) {
          return violate(session, "callの項目が足りないか、形が違います");
        }
        // 同じ命令を二重に実行しないよう、重なったidは受け付けない。
        if (session.callIds.has(id)) return violate(session, "callのidが重なっています");
        session.callIds.add(id);
        void onCall(session, id, name, message.input);
        return;
      }
      default:
        violate(session, "アプリが受け取れないtypeです");
    }
  }

  function connect(url: string, passphrase: string): void {
    if (current) end(current, "by_user", "つなぎ直すために切りました");
    const fail = (code: ReasonCode, reason: string) =>
      setState({ status: "disconnected", stage: "input", code, reason });
    const secret = passphrase.trim();
    if (!RANDOM_TEXT.test(secret)) {
      return fail("invalid_passphrase", "合言葉の形が違います。コントローラーが表示した文字列をそのまま入れてください");
    }
    if (url.includes(secret)) return fail("invalid_url", "接続先の住所に合言葉を入れないでください");
    if (!globalThis.crypto?.subtle) {
      return fail("unavailable", "このページでは暗号の機能が使えません。httpsかlocalhostで開いてください");
    }
    const session: Session = {
      transport: null,
      passphrase: secret,
      phase: "open",
      appNonce: "",
      callIds: new Set(),
      timer: undefined,
    };
    current = session;
    setState({ status: "connecting", stage: "open" });
    if (current !== session) return;
    startTimer(
      session,
      openTimeoutMs,
      "時間内にコントローラーにつながりませんでした。ブラウザが接続の許可を聞いていたら、許可してから、もう一度「つなぐ」を押してください",
    );
    try {
      session.transport = options.transport(url, {
        onOpen: () => onOpen(session),
        onMessage: (text) => onMessage(session, text),
        onInvalid: () => violate(session, "文字列ではないメッセージ"),
        onClose: () => {
          const reasons = {
            open: "コントローラーにつながりません。起動しているか、住所と、許可した接続元を確かめてください",
            await_challenge:
              "helloを送ったあとで切られました。コントローラーが古い版の可能性があります。接続の手順書を読み直して、作り直してください",
            verifying: "証明を確かめている間に切られました",
            await_ready: "authを送ったあとで切られました。合言葉が合っていない可能性があります",
            connected: "コントローラーとの接続が切れました",
          };
          end(session, session.phase === "open" ? "open_failed" : "closed", reasons[session.phase]);
        },
      });
    } catch (error) {
      current = null;
      clearTimeout(session.timer);
      if (error instanceof TransportError) fail("invalid_url", error.message);
      else setState({ status: "disconnected", stage: "open", code: "open_failed", reason: "接続を始められませんでした" });
    }
  }

  return {
    connect,
    disconnect() {
      if (current) end(current, "by_user", "切断しました");
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setTools(next) {
      tools = next;
      if (current?.phase === "connected") sendTools(current);
    },
  };
}
