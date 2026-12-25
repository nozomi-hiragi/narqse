import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import type { Client, ClientState, Stage } from "../../qizu/app/client";
import { DEFAULT_URL, isLoopbackDenied } from "../../qizu/app/websocket";

const STEPS: readonly { stage: Stage; label: string }[] = [
  { stage: "open", label: "接続を開く" },
  { stage: "challenge", label: "相手を確かめる" },
  { stage: "ready", label: "確認が済む" },
  { stage: "session", label: "接続済み" },
];

type Progress = "done" | "current" | "stopped" | "todo";

const PROGRESS_TEXT: Record<Progress, string> = {
  done: "済み",
  current: "いまここ",
  stopped: "ここで止まりました",
  todo: "まだ",
};

function progressOf(state: ClientState, index: number): Progress {
  if (state.status === "idle") return "todo";
  if (state.status === "connected") return "done";
  // 入力の確認で止まったときは -1 になり、どの手順も「まだ」
  const at = STEPS.findIndex((step) => step.stage === state.stage);
  if (index < at) return "done";
  if (index > at) return "todo";
  return state.status === "connecting" ? "current" : "stopped";
}

function statusText(state: ClientState): string {
  switch (state.status) {
    case "idle":
      return "まだ接続していません。";
    case "connecting":
      return `つないでいます: ${STEPS.find((step) => step.stage === state.stage)?.label ?? ""}`;
    case "connected":
      return "接続済みです。";
    case "disconnected":
      return state.code === "by_user" ? state.reason : `止まりました: ${state.reason}`;
  }
}

/**
 * 入力欄の合言葉でつなぐ。合言葉はReactの状態にも保存先にも持たない。
 * 失敗しても打ち直さずに済むように入力欄は消さない（つながると入力欄ごとなくなる）。
 */
export function connectWith(client: Client, url: string, input: { readonly value: string }): void {
  client.connect(url, input.value);
}

/** 「AIとつなぐ」のボタンと画面。画面を閉じても接続は続く。 */
export function ConnectDialog({ client }: { client: Client }) {
  const state = useSyncExternalStore(
    useCallback((listener: () => void) => client.subscribe(listener), [client]),
    () => client.getState(),
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const requestRef = useRef<HTMLTextAreaElement>(null);
  const passphraseRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(DEFAULT_URL);
  const [copyMessage, setCopyMessage] = useState("");
  const connected = state.status === "connected";
  const connecting = state.status === "connecting";
  const openFailed = state.status === "disconnected" && state.code === "open_failed";
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    if (!openFailed) return;
    let current = true;
    void isLoopbackDenied().then((result) => current && setDenied(result));
    return () => {
      current = false;
      setDenied(false);
    };
  }, [openFailed]);
  const request = `${new URL("qizu/connect.md", document.baseURI).href} を読んで、このPCからNarqseを操作できるようにつないでください。`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(request);
      setCopyMessage("コピーしました");
    } catch {
      requestRef.current?.select();
      setCopyMessage("コピーできませんでした。選ばれている文を、手でコピーしてください。");
    }
  };

  const connect = (event: FormEvent) => {
    event.preventDefault();
    const input = passphraseRef.current;
    if (!input) return;
    connectWith(client, url, input);
  };

  return (
    <>
      <button
        type="button"
        className={connected ? "connect-open connected" : "connect-open"}
        aria-haspopup="dialog"
        onClick={() => {
          setCopyMessage("");
          dialogRef.current?.showModal();
        }}
      >
        AIとつなぐ{connected && "（✓ 接続中）"}
      </button>
      <dialog ref={dialogRef} className="connect" aria-labelledby="connect-title">
        <div className="connect-head">
          <h2 id="connect-title">AIとつなぐ</h2>
          <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
        </div>

        {connected ? (
          <>
            <p>つながっている間、AIは曲の変更と再生ができます。変更は「元に戻す」で戻せます。</p>
            <button type="button" onClick={() => client.disconnect()}>切断</button>
          </>
        ) : (
          <>
            <h3>1. AIに頼む</h3>
            <textarea ref={requestRef} aria-label="AIへの依頼文" readOnly rows={3} value={request} />
            <div className="connect-row">
              <button type="button" onClick={() => void copy()}>コピー</button>
              <span role="status">{copyMessage}</span>
            </div>

            <h3>2. 合言葉を入れる</h3>
            <form onSubmit={connect}>
              <div className="connect-row">
                <input ref={passphraseRef} type="password" autoComplete="off" aria-label="合言葉" placeholder="合言葉" />
                <button type="submit" disabled={connecting}>つなぐ</button>
                {connecting && <button type="button" onClick={() => client.disconnect()}>中止</button>}
              </div>
              <details>
                <summary>くわしい設定</summary>
                <label>
                  接続先
                  <input type="text" spellCheck={false} value={url} onChange={(event) => setUrl(event.target.value)} />
                </label>
              </details>
            </form>
            <p className="hint">ブラウザに、このデバイス上のアプリへの接続を許可するか聞かれたら、許可してください。</p>
          </>
        )}

        <h3>接続チェック</h3>
        <ol>
          {STEPS.map((step, index) => {
            const progress = progressOf(state, index);
            return (
              <li key={step.stage} className={progress}>
                {step.label}（{PROGRESS_TEXT[progress]}）
              </li>
            );
          })}
        </ol>
        <p role="status">{statusText(state)}</p>
        {denied && (
          <p role="alert">
            ブラウザが、このPCの中への接続を止めています。アドレスバーの左にあるアイコンからサイトの設定を開き、ローカルネットワークやこのデバイス上のアプリへの接続を許可してから、もう一度つないでください。
          </p>
        )}
      </dialog>
    </>
  );
}
