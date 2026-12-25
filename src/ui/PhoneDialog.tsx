import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DEFAULT_DRUM_ROWS, DRUM_SOUNDS, KEY_PITCHES } from "../core/song";
import { getLiveInput } from "../live/liveInput";
import { createHost } from "../phone/host";
import { parseAddresses } from "../phone/sdp";
import { canHost, createHostLink } from "../phone/ufragLink";
import { forgetPhones, rememberedPhones } from "../phone/remember";
import type { Updates } from "../pwa/updates";
import { runUiAction, useUiAction } from "./uiActions";
import { useUpdateState } from "./UpdateDialog";
import "./phone-dialog.css";

const source = (id: number) => `phone:${id}`;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** 手で入れたPCの住所。このブラウザの中だけに覚える。 */
const ADDRESS_KEY = "narqse:phone-address";
function savedAddress(): string {
  try {
    return localStorage.getItem(ADDRESS_KEY) ?? "";
  } catch {
    return "";
  }
}

const createPhoneHost = (getAddress: () => string) =>
  createHost({
    createLink: () => createHostLink(parseAddresses(getAddress()) ?? []),
    input: {
      press: (id, note, how) => getLiveInput()?.press(source(id), KEY_PITCHES[note]!, how),
      release: (id) => getLiveInput()?.release(source(id)),
      drum: (drum, how) => getLiveInput()?.drum(DRUM_SOUNDS[drum]!, how),
      sounds: () => getLiveInput()?.sounds() ?? { sound: "soft", kit: "standard" },
      rows: () => (getLiveInput()?.rows() ?? DEFAULT_DRUM_ROWS).map((sound) => DRUM_SOUNDS.indexOf(sound)),
    },
  });

/** QRコードの画像（data URL）。部品は、使うときにだけ読み込む。 */
async function qrImage(text: string): Promise<string> {
  const { renderSVG } = await import("uqr");
  return `data:image/svg+xml,${encodeURIComponent(renderSVG(text, { ecc: "L", border: 4 }))}`;
}

function CopyButton({ text, label }: { text: string; label: string }) {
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
    <>
      <button type="button" onClick={() => void copy()}>{label}</button> <span role="status">{copied}</span>
    </>
  );
}

/** つながらないときに伝えてもらう診断。 */
function Diagnostics({ text }: { text: string }) {
  return (
    <details>
      <summary>つながらないときの診断</summary>
      <pre className="phone-diagnostics">{text}</pre>
      <CopyButton text={text} label="コピー" />
    </details>
  );
}

/** QRコードを出しても必ず失敗するブラウザでは、先に伝える。 */
function OtherBrowser() {
  const url = new URL(".", document.baseURI).href;
  return (
    <>
      <p role="alert">この機能は、PCのChromeかEdgeで開いてください。今のブラウザでは、スマホとつなげません。</p>
      <p className="connect-row">
        <input type="text" readOnly aria-label="NarqseのURL" value={url} onFocus={(event) => event.target.select()} />
        <CopyButton text={url} label="URLをコピー" />
      </p>
      <p className="hint">
        曲はブラウザごとに保存されます。今の曲を続けるときは、「ファイル」の「曲をファイルに書き出す」で保存し、ChromeかEdgeで読み込んでください。
      </p>
    </>
  );
}

/** PCの住所を入れる欄。使うたびに打たなくてよいように覚える。 */
function AddressForm({ value, open, onSave }: { value: string; open: boolean; onSave(address: string): void }) {
  const [draft, setDraft] = useState(value);
  const [message, setMessage] = useState("");
  return (
    <details open={open}>
      <summary>つながらないとき（PCの住所を入れる）</summary>
      <form
        className="connect-row"
        onSubmit={(event) => {
          event.preventDefault();
          const addresses = parseAddresses(draft);
          if (addresses === null) {
            setMessage("192.168.0.10 や 100.64.0.10 のような、数字4つの住所を入れてください（2つまで）。");
            return;
          }
          setDraft(addresses.join(" "));
          setMessage(addresses.length > 0 ? "覚えました。新しいQRコードを読んでください。" : "住所を消しました。");
          onSave(addresses.join(" "));
        }}
      >
        <input
          type="text"
          aria-label="PCの住所"
          placeholder="100.64.0.10"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit">覚えてQRコードを作り直す</button>
      </form>
      <p role="status">{message}</p>
      <p className="hint">
        一度入れれば、次からは要りません。Tailscaleを使っているときは、TailscaleのメニューにあるこのPCの住所（100.で始まる）を入れ、スマホでもTailscaleをオンにしてください。
        使っていないときは、Macの「システム設定」→「Wi-Fi」→「詳細」にあるIPアドレスを入れてください。
      </p>
    </details>
  );
}

/** 「スマホで弾く（ベータ）」の画面。つながったあとは、画面を閉じても続く。 */
export function PhoneDialog({ updates, onConnected }: { updates: Updates; onConnected?(connected: boolean): void }) {
  const updateReady = useUpdateState(updates).phase === "ready";
  const [address, setAddress] = useState(savedAddress);
  const addressRef = useRef(address);
  const [host] = useState(() => createPhoneHost(() => addressRef.current));
  const state = useSyncExternalStore(
    useCallback((listener: () => void) => host.subscribe(listener), [host]),
    () => host.getState(),
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const connected = state.phase === "connected";
  const supported = canHost(navigator.userAgent);
  const url = state.offer === null ? null : `${new URL("phone.html", document.baseURI).href}#${state.offer}`;

  useEffect(() => () => host.stop(), [host]);
  useEffect(() => onConnected?.(connected), [connected, onConnected]);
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

  useUiAction("phone", () => {
    // 音を出すには利用者の操作が要るので、ここで用意する
    getLiveInput()?.unlock();
    if (supported && !connected) void host.start();
    dialogRef.current?.showModal();
  });

  return (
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

      {!supported ? (
        <OtherBrowser />
      ) : connected ? (
        <>
          <p role="status">
            スマホがつながりました。往復の遅延: {state.rtt === null ? "測っています" : `${state.rtt}ミリ秒`}
          </p>
          <p className="hint">この画面を閉じても、つながったままです。「弾いた音を記録」を押すと、スマホで弾いた音も記録されます。</p>
          <button type="button" onClick={() => host.disconnect()}>切断</button>
        </>
      ) : (
        <>
          {updateReady && (
            <p className="connect-row">
              <span>新しい版があります。スマホ側の画面はいつも最新なので、先に更新するとつながりやすくなります。</span>
              <button
                type="button"
                onClick={() => {
                  dialogRef.current?.close();
                  runUiAction("update");
                }}
              >
                更新の画面を開く
              </button>
            </p>
          )}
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
              <p>スマホのカメラで読んでください。読むだけでつながります。スマホは、このPCと同じWi-Fi（またはTailscale）につないでください。</p>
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
          <AddressForm
            value={address}
            open={address !== "" || state.phase === "closed"}
            onSave={(next) => {
              addressRef.current = next;
              setAddress(next);
              try {
                if (next === "") localStorage.removeItem(ADDRESS_KEY);
                else localStorage.setItem(ADDRESS_KEY, next);
              } catch {
                // 覚えられなくても、今回は使える
              }
              void host.start();
            }}
          />
          {rememberedPhones().length > 0 && (
            <p className="connect-row">
              <span className="hint">前につないだスマホは、QRコードを読むとすぐつながります。</span>
              <button
                type="button"
                onClick={() => {
                  forgetPhones();
                  void host.start();
                }}
              >
                覚えたスマホを忘れる
              </button>
            </p>
          )}
          {state.diagnostics !== "" && <Diagnostics text={state.diagnostics} />}
        </>
      )}
      {supported && <p className="hint">
        外のサーバーは使いません。QRコードには、つなぐための情報（このネットワークの中の住所など）が入っています。これを読んだ端末は演奏できるので、人に見せないでください。
      </p>}
    </dialog>
  );
}
