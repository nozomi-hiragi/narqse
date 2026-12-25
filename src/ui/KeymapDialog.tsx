import { useEffect, useRef, useState } from "react";
import { assignKey, DEFAULT_KEYMAP, keyName, NOTE_SLOTS, PRESETS, rejectReason, sameKeymap, SLOT_NAMES } from "../live/keymap";
import { keymapStore, useKeyLayout, useKeymap } from "./useKeymap";
import "./keymap.css";

/** 一部のキーボードでは半角/全角が Backquote になるので、code だけでなく key でも見分ける。 */
const IME_KEYS = /^(Zenkaku|Hankaku|ZenkakuHankaku|HankakuZenkaku|KanjiMode|Eisu|Alphanumeric)$/;

/** 「キー配置を変える」のボタンと画面。 */
export function KeymapDialog() {
  const keymap = useKeymap();
  const layout = useKeyLayout();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [waiting, setWaiting] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const name = (code: string) => keyName(code, layout);

  useEffect(() => {
    if (waiting === null) return;
    // ブラウザによってはボタンを押してもフォーカスが移らないので、windowで受ける
    const onKeyDown = (event: KeyboardEvent) => {
      // ⌘+Wなどのブラウザの操作は止めない
      if ((event.metaKey && event.key !== "Meta") || (event.ctrlKey && event.key !== "Control")) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (event.code === "Escape" || event.key === "Escape") {
        setWaiting(null);
        setMessage("割り当てを取りやめました。");
        return;
      }
      const reason = IME_KEYS.test(event.key)
        ? "日本語入力の切り替えに使うキーは、割り当てられません。"
        : rejectReason(event.code);
      if (reason !== null) {
        setMessage(`${reason}ほかのキーを押してください（Escで取りやめ）。`);
        return;
      }
      const result = assignKey(keymapStore.get(), waiting, event.code);
      keymapStore.set(result.keymap);
      setWaiting(null);
      const { swapped } = result;
      const assigned = `「${SLOT_NAMES[waiting]}」を ${keyName(event.code, layout)} にしました。`;
      setMessage(
        swapped === null
          ? assigned
          : `${assigned}このキーは「${SLOT_NAMES[swapped]}」で使っていたので入れ替えて、「${SLOT_NAMES[swapped]}」は ${keyName(result.keymap[swapped]!, layout)} になりました。`,
      );
    };
    // Spaceはkeyupでボタンが押されるブラウザがあるので、こちらも止める
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [waiting, layout]);

  const reset = () => {
    setWaiting(null);
    setMessage("");
  };

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          reset();
          dialogRef.current?.showModal();
        }}
      >
        キー配置を変える
      </button>
      <dialog
        ref={dialogRef}
        className="keymap"
        aria-labelledby="keymap-title"
        onCancel={(event) => {
          if (waiting === null) return;
          event.preventDefault();
          reset();
        }}
        onClose={reset}
      >
        <div className="keymap-head">
          <h2 id="keymap-title">キー配置を変える</h2>
          <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
        </div>
        <p>変えたい音のボタンを押してから、使うキーを押します。Escで取りやめます。</p>

        <h3>よくある配置から選ぶ</h3>
        <div className="keymap-presets">
          {PRESETS.map((preset) => (
            <button
              key={preset.join()}
              type="button"
              aria-pressed={sameKeymap(keymap, preset)}
              onClick={() => {
                keymapStore.set(preset);
                setWaiting(null);
                setMessage("配置を切り替えました。");
              }}
            >
              {preset.slice(0, NOTE_SLOTS).map(name).join(" ")}
              <small>
                オクターブは {preset.slice(NOTE_SLOTS).map(name).join(" / ")}
                {preset === DEFAULT_KEYMAP && "（初期値）"}
              </small>
            </button>
          ))}
        </div>

        <h3>1つずつ変える</h3>
        <ul className="keymap-slots">
          {SLOT_NAMES.map((slotName, slot) => (
            <li key={slotName}>
              <button
                type="button"
                data-waiting={waiting === slot}
                onClick={() => {
                  setWaiting(slot);
                  setMessage(`「${slotName}」に使うキーを押してください。`);
                }}
              >
                <span>{slotName}</span>
                {waiting === slot ? <strong>キーを押してください</strong> : <kbd>{name(keymap[slot]!)}</kbd>}
              </button>
            </li>
          ))}
        </ul>
        <p className="keymap-message" role="status">{message}</p>
      </dialog>
    </>
  );
}
