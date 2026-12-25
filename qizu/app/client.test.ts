import { afterEach, describe, expect, it, vi } from "vitest";
import { computeProof, createClient, MAX_MESSAGE_BYTES, type Tool } from "./client";
import { TransportError, type TransportEvents, type TransportFactory } from "./transport";
import { checkUrl, DEFAULT_URL, openWebSocket } from "./websocket";

// 仕様の計算例
const PASS = "AAECAwQFBgcICQoLDA0ODw";
const APP_NONCE = "EBESExQVFhcYGRobHB0eHw";
const CONTROLLER_NONCE = "ICEiIyQlJicoKSorLC0uLw";
const CONTROLLER_PROOF = "Ba5YHzn1yUklNd4oMPISXd6mx7VVP6qsrGRozO8WO0I";
const APP_PROOF = "PqoghstF-n1LSInBWRJs99yINSM-IRRS2uHxZ4NHAUw";

function fake() {
  const sent: Record<string, unknown>[] = [];
  const links: TransportEvents[] = [];
  const closed = vi.fn();
  const factory: TransportFactory = (_url, events) => {
    links.push(events);
    return { send: (text) => void sent.push(JSON.parse(text)), close: closed };
  };
  const link = () => links[links.length - 1]!;
  const receive = (message: object | string) =>
    link().onMessage(typeof message === "string" ? message : JSON.stringify(message));
  return { sent, closed, factory, link, receive };
}

const echo: Tool = {
  name: "echo",
  description: "そのまま返す",
  inputSchema: { type: "object" },
  execute: (input) => input,
};

/** 仕様の例と同じアプリのnonceになるようにする。 */
function fixNonce() {
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    const bytes = array as unknown as Uint8Array;
    bytes.forEach((_, i) => (bytes[i] = 16 + i));
    return array;
  });
}

function setup(tools: Tool[] = [echo], timeoutMs?: number) {
  fixNonce();
  const controller = fake();
  const client = createClient({ app: "narqse", tools, transport: controller.factory, timeoutMs });
  client.connect(DEFAULT_URL, PASS);
  return { client, ...controller };
}

const challenge = { type: "challenge", nonce: CONTROLLER_NONCE, proof: CONTROLLER_PROOF };

async function connected(tools: Tool[] = [echo]) {
  const s = setup(tools);
  s.link().onOpen();
  s.receive(challenge);
  await vi.waitFor(() => expect(s.sent).toHaveLength(2));
  s.receive({ type: "ready" });
  return s;
}

const call = (id: string, name = "echo", input: unknown = {}) => ({ type: "call", id, name, input });
const disconnected = (stage: string, code: string) => ({ status: "disconnected", stage, code });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("証明", () => {
  it("仕様の計算例と一致する", async () => {
    expect(await computeProof(PASS, "controller", APP_NONCE, CONTROLLER_NONCE)).toBe(CONTROLLER_PROOF);
    expect(await computeProof(PASS, "app", APP_NONCE, CONTROLLER_NONCE)).toBe(APP_PROOF);
  });
});

describe("接続", () => {
  it("正常な流れ", async () => {
    const s = await connected();
    expect(s.sent).toEqual([
      { type: "hello", version: 1, app: "narqse", nonce: APP_NONCE },
      { type: "auth", proof: APP_PROOF },
      { type: "tools", tools: [{ name: "echo", description: "そのまま返す", inputSchema: { type: "object" } }] },
    ]);
    expect(s.client.getState()).toEqual({ status: "connected" });
    s.receive(call("1", "echo", { a: 1 }));
    await vi.waitFor(() => expect(s.sent[3]).toEqual({ type: "result", id: "1", ok: true, value: { a: 1 } }));
  });

  it("証明が合わなければ、authを送らずに切る", async () => {
    const s = setup();
    s.link().onOpen();
    s.receive({ ...challenge, proof: APP_PROOF });
    await vi.waitFor(() => expect(s.client.getState()).toMatchObject(disconnected("challenge", "proof_mismatch")));
    expect(s.sent).toHaveLength(1);
    expect(s.closed).toHaveBeenCalled();
    expect(JSON.stringify(s.client.getState())).not.toContain(PASS);
  });

  it.each([
    ["challengeより先のready", { type: "ready" }],
    ["ready前のcall", call("1")],
    ["知らないtype", { type: "nope" }],
    ["JSONでない", "{"],
    ["nonceがない", { type: "challenge", proof: CONTROLLER_PROOF }],
  ])("%s は切る", (_name, message) => {
    const s = setup();
    s.link().onOpen();
    s.receive(message);
    expect(s.client.getState()).toMatchObject(disconnected("challenge", "protocol_violation"));
  });

  it("auth後でready前のcallは実行しない", async () => {
    const execute = vi.fn();
    const s = setup([{ ...echo, execute }]);
    s.link().onOpen();
    s.receive(challenge);
    await vi.waitFor(() => expect(s.sent).toHaveLength(2));
    s.receive(call("1"));
    expect(s.client.getState()).toMatchObject(disconnected("ready", "protocol_violation"));
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([false, true])("10秒で時間切れ（開いたあと: %s）", (opened) => {
    vi.useFakeTimers();
    const s = setup();
    if (opened) s.link().onOpen();
    vi.advanceTimersByTime(9_999);
    expect(s.client.getState().status).toBe("connecting");
    vi.advanceTimersByTime(1);
    expect(s.client.getState()).toMatchObject(disconnected(opened ? "challenge" : "open", "timeout"));
  });

  it("大きすぎるメッセージは切る（バイト数で数える）", async () => {
    const s = await connected();
    s.receive(JSON.stringify(call("1", "echo", { a: "あ".repeat(MAX_MESSAGE_BYTES / 3) })));
    expect(s.client.getState()).toMatchObject(disconnected("session", "too_large"));
  });

  it("切断後の返事は送らない。つなぎ直した接続にも送らない", async () => {
    let finish: (value: string) => void = () => {};
    const s = await connected([{ ...echo, execute: () => new Promise((resolve) => (finish = resolve)) }]);
    s.receive(call("1"));
    s.link().onClose();
    expect(s.client.getState()).toMatchObject(disconnected("session", "closed"));
    s.client.connect(DEFAULT_URL, PASS);
    s.link().onOpen();
    const count = s.sent.length;
    finish("遅い返事");
    await Promise.resolve();
    await Promise.resolve();
    expect(s.sent).toHaveLength(count);
  });

  it("自動で再接続しない", async () => {
    const factory = vi.fn<TransportFactory>(() => ({ send: () => {}, close: () => {} }));
    const client = createClient({ app: "narqse", tools: [], transport: factory });
    client.connect(DEFAULT_URL, PASS);
    factory.mock.calls[0]![1].onClose();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(client.getState()).toMatchObject(disconnected("open", "open_failed"));
  });

  it("人が考えたような短い合言葉は使わない", () => {
    const factory = vi.fn<TransportFactory>();
    const client = createClient({ app: "narqse", tools: [], transport: factory });
    client.connect(DEFAULT_URL, "password");
    expect(client.getState()).toMatchObject(disconnected("input", "invalid_passphrase"));
    expect(factory).not.toHaveBeenCalled();
  });
});

describe("命令の失敗", () => {
  const thrower = (name: string, error: unknown): Tool => ({
    ...echo,
    name,
    execute: () => {
      throw error;
    },
  });

  it("codeで区別し、想定外の詳細は出さない", async () => {
    const s = await connected([
      thrower("bad", Object.assign(new Error("範囲外です"), { code: "invalid_input" })),
      thrower("boom", new Error("内部の詳細")),
    ]);
    s.receive(call("1", "bad"));
    s.receive(call("2", "boom"));
    s.receive(call("3", "none"));
    s.receive(call("4", "bad", null));
    await vi.waitFor(() => expect(s.sent).toHaveLength(7));
    const errors = Object.fromEntries(s.sent.slice(3).map((m) => [m.id as string, m.error]));
    expect(errors["1"]).toEqual({ code: "invalid_input", message: "範囲外です" });
    expect(errors["2"]).toEqual({ code: "failed", message: "命令を実行できませんでした" });
    expect(errors["3"]).toMatchObject({ code: "unknown_tool" });
    expect(errors["4"]).toMatchObject({ code: "invalid_input" });
  });

  it("大きすぎる結果はfailedにする", async () => {
    const s = await connected([{ ...echo, execute: () => "a".repeat(MAX_MESSAGE_BYTES) }]);
    s.receive(call("1"));
    await vi.waitFor(() => expect(s.sent[3]).toMatchObject({ id: "1", ok: false, error: { code: "failed" } }));
  });

  it("idが重なったら実行せずに切る", async () => {
    const execute = vi.fn();
    const s = await connected([{ ...echo, execute }]);
    s.receive(call("1"));
    s.receive(call("1"));
    expect(execute).toHaveBeenCalledTimes(1);
    expect(s.client.getState()).toMatchObject(disconnected("session", "protocol_violation"));
  });
});

describe("WebSocketの接続先", () => {
  it.each([DEFAULT_URL, "ws://localhost:47800/qizu", "ws://[::1]:47800/qizu"])("%s は許す", (url) => {
    expect(checkUrl(url)).toBe(url);
  });

  it.each([
    "wss://127.0.0.1/qizu",
    "http://127.0.0.1/qizu",
    "ws://example.com/qizu",
    "ws://127.0.0.1.example.com/qizu",
    "ws://localhost.example.com/qizu",
    "ws://0.0.0.0/qizu",
    "ws://127.0.0.1@example.com/qizu",
    "ws://user@127.0.0.1/qizu",
    "ws://127.0.0.1/qizu?token=x",
    "qizu",
  ])("%s は断る", (url) => {
    expect(() => checkUrl(url)).toThrow(TransportError);
  });

  it("断る住所は接続前の理由になる", () => {
    const client = createClient({ app: "narqse", tools: [], transport: openWebSocket });
    client.connect("ws://example.com/qizu", PASS);
    expect(client.getState()).toMatchObject(disconnected("input", "invalid_url"));
  });
});
