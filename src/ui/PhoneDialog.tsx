import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DRUM_SOUNDS, PITCHES } from "../core/song";
import { getLiveInput } from "../live/liveInput";
import { createHost } from "../phone/host";
import { createHostLink } from "../phone/ufragLink";
import "./phone-dialog.css";

const source = (id: number) => `phone:${id}`;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

const createPhoneHost = () =>
  createHost({
    createLink: createHostLink,
    input: {
      press: (id, note) => getLiveInput()?.press(source(id), PITCHES[note]!),
      release: (id) => getLiveInput()?.release(source(id)),
      drum: (drum) => getLiveInput()?.drum(DRUM_SOUNDS[drum]!),
    },
  });

/** QRコードの画像（data URL）。部品は、使うときにだけ読み込む。 */
async function qrImage(text: string): Promise<string> {
  const { renderSVG } = await import("uqr");
  return `data:image/svg+xml,${encodeURIComponent(renderSVG(text, { ecc: "L", border: 4 }))}`;
}

/** つながらないときに伝えてもらう診断。 */
function Diagnostics({ text }: { text: string }) {
  const [copied, setCopied] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("コピーしました");
    } catch {
      setCopied("コピーできませんでした。文を選んでコピーしてください。");
    }
  };
  return (
    <details>
      <summary>つながらないときの診断</summary>
      <pre className="phone-diagnostics">{text}</pre>
      <button type="button" onClick={() => void copy()}>コピー</button> <span role="status">{copied}</span>
    </details>
  );
}

/** 「スマホで弾く（ベータ）」のボタンと画面。つながったあとは、画面を閉じても続く。 */
export function PhoneDialog() {
  const [host] = useState(createPhoneHost);
  const state = useSyncExternalStore(
    useCallback((listener: () => void) => host.subscribe(listener), [host]),
    () => host.getState(),
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const connected = state.phase === "connected";
  const url = state.offer === null ? null : `${new URL("phone.html", document.baseURI).href}#${state.offer}`;

  useEffect(() => () => host.stop(), [host]);
  useEffect(() => {
    setImage(null);
    setFailed(false);
    if (url === null) return;
    let current = true;
    void qrImage(url).then(
      (result) => current && setImage(result),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [url]);

  return (
    <>
      <button
        type="button"
        className={connected ? "connect-open connected" : "connect-open"}
        aria-haspopup="dialog"
        onClick={() => {
          // 音を出すには利用者の操作が要るので、ここで用意する
          getLiveInput()?.unlock();
          if (!connected) void host.start();
          dialogRef.current?.showModal();
        }}
      >
        スマホで弾く（ベータ）{connected && "（✓ 接続中）"}
      </button>
      <dialog
        ref={dialogRef}
        className="connect"
        aria-labelledby="phone-title"
        onClose={() => {
          if (host.getState().phase !== "connected") host.stop();
        }}
      >
        <div className="connect-head">
          <h2 id="phone-title">スマホで弾く（ベータ）</h2>
          <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
        </div>

        {connected ? (
          <>
            <p role="status">
              スマホがつながりました。往復の遅延: {state.rtt === null ? "測っています" : `${state.rtt}ミリ秒`}
            </p>
            <p className="hint">この画面を閉じても、つながったままです。「弾いた音を記録」を押すと、スマホで弾いた音も記録されます。</p>
            <button type="button" onClick={() => host.disconnect()}>切断</button>
          </>
        ) : (
          <>
            {state.message !== null && <p role="alert">{state.message}</p>}
            {state.phase === "preparing" && <p role="status">準備しています…</p>}
            {state.phase === "connecting" && (
              <p role="status">
                つないでいます… <progress value={state.progress} />
              </p>
            )}
            {state.phase === "closed" && (
              <button type="button" onClick={() => void host.start()}>新しいQRコードを出す</button>
            )}
            {state.phase === "offer" && url !== null && (
              <>
                <p>スマホのカメラで読んでください。読むだけでつながります。スマホは、このPCと同じWi-Fiにつないでください。</p>
                {image !== null && <img className="phone-qr" src={image} alt="スマホ用の演奏画面を開くQRコード" />}
                {failed && <p role="alert">QRコードを作れませんでした。下のURLをスマホで開いてください。</p>}
                <details>
                  <summary>QRコードが読めないとき</summary>
                  <input type="text" readOnly aria-label="スマホで開くURL" value={url} onFocus={(event) => event.target.select()} />
                </details>
                {LOCAL_HOSTS.includes(location.hostname) && (
                  <p role="alert">このアドレスはこのPCの中だけのものなので、スマホからは開けません。公開しているページで使ってください。</p>
                )}
                <p className="hint">QRコードは5分で作り直します。</p>
              </>
            )}
            {state.diagnostics !== "" && <Diagnostics text={state.diagnostics} />}
          </>
        )}
        <p className="hint">
          外のサーバーは使いません。QRコードには、つなぐための情報（このネットワークの中の住所など）が入っています。これを読んだ端末は演奏できるので、人に見せないでください。
        </p>
      </dialog>
    </>
  );
}
