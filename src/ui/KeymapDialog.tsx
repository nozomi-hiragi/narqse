import { useEffect, useRef, useState } from "react";
import { KEY_PITCHES, pitchName } from "../core/song";
import type { Engine } from "../core/types";
import { capRejectReason, type KeyboardKind, type Stagger } from "../live/keyboards";
import type { PressMode } from "../live/keyInput";
import {
  applyPreset, assignKey, DEFAULT_KEYMAP, PRESETS, sameKeymap, sameNotes, SLOT_NAMES, slotOf, type Keymap,
} from "../live/keymap";
import { KeymapKeys, KeymapNotes, type KeymapViewProps } from "./KeymapBoard";
import { editorStore, notePart } from "./layoutState";
import { runUiAction, useUiAction } from "./uiActions";
import { keyboardStore, keymapStore, useKeyboardView, useKeymap, useKeyName } from "./useKeymap";
import { useKeymapDrag, type DragSource, type DropTarget } from "./useKeymapDrag";
import "./keymap.css";

/** 一部のキーボードでは半角/全角が Backquote になるので、code だけでなく key でも見分ける。 */
const IME_KEYS = /^(Zenkaku|Hankaku|ZenkakuHankaku|HankakuZenkaku|KanjiMode|Eisu|Alphanumeric)$/;
/** 画面の操作に使うので、奪わないキー。 */
const NAVIGATION = /^(Tab|Enter|NumpadEnter|Space|Arrow.+)$/;

const KINDS: readonly { kind: KeyboardKind; label: string }[] = [
  { kind: "us", label: "US（英字）" },
  { kind: "jis", label: "JIS（日本語）" },
];

const STAGGERS: readonly { stagger: Stagger; label: string }[] = [
  { stagger: "row", label: "横ずれ（普通）" },
  { stagger: "column", label: "縦ずれ（左右分割）" },
  { stagger: "grid", label: "ずれなし（格子）" },
];

const PRESSES: readonly { press: PressMode; label: string }[] = [
  { press: "step", label: "押すたびに変える" },
  { press: "hold", label: "押している間だけ" },
];

/** 選んでいるもの。音や機能か、キー（空のキーも選べる）。 */
type Selection = { slot: number } | { code: string } | null;

/** 「キー配置を変える」のボタンと画面。 */
export function KeymapDialog({ engine }: { engine: Engine }) {
  const keymap = useKeymap();
  const { kind, stagger, press } = useKeyboardView();
  const name = useKeyName();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<readonly Keymap[]>([]);
  const [lit, setLit] = useState<ReadonlySet<string>>(new Set());
  /** パソコンのキーで鳴らしている音の止め方。 */
  const sounding = useRef(new Map<string, () => void>());
  /** 選んでいるときに押したShift。Shift+Tabに使うことがあるので、単独で離したときに置く。 */
  const loneShift = useRef<string | null>(null);

  const selectedSlot = selection === null ? null : "slot" in selection ? selection.slot : slotOf(selection.code, keymap);
  const selectedCode = selection === null ? null : "code" in selection ? selection.code : keymap[selection.slot]!;

  const commit = (next: Keymap) => {
    const previous = keymapStore.get();
    if (sameKeymap(previous, next)) return;
    setHistory((list) => [...list, previous]);
    keymapStore.set(next);
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    keymapStore.set(previous);
    setSelection(null);
    setMessage("1つ前の配置に戻しました。");
  };

  const preview = (slot: number) => {
    const pitch = KEY_PITCHES[slot];
    if (pitch) engine.previewNote(pitch, notePart(editorStore.get()));
  };

  const place = (slot: number, code: string, on: KeyboardKind = keyboardStore.get().kind) => {
    const reason = capRejectReason(code, on);
    if (reason !== null) {
      setMessage(reason);
      return;
    }
    const result = assignKey(keymapStore.get(), slot, code);
    commit(result.keymap);
    setSelection(null);
    const { swapped } = result;
    let text = `「${SLOT_NAMES[slot]}」を ${name(code)} にしました。`;
    if (swapped !== null) {
      const moved = result.keymap[swapped]!;
      text += `入れ替えて、「${SLOT_NAMES[swapped]}」は${moved === null ? "キーなし" : ` ${name(moved)} `}になりました。`;
    }
    setMessage(text);
  };

  const remove = (slot: number) => {
    commit(assignKey(keymapStore.get(), slot, null).keymap);
    setSelection(null);
    setMessage(`「${SLOT_NAMES[slot]}」をキーから外しました。`);
  };

  const cancelSelection = () => {
    setSelection(null);
    setMessage("選ぶのを取りやめました。");
  };

  const selectSlot = (slot: number) => {
    setSelection({ slot });
    preview(slot);
    setMessage(`「${SLOT_NAMES[slot]}」を選びました。置きたいキーを押してください。`);
  };

  const selectKey = (code: string) => {
    const slot = slotOf(code, keymapStore.get());
    setSelection({ code });
    if (slot === null) {
      setMessage(`${name(code)} のキーを選びました。置きたい音や機能を押してください。`);
      return;
    }
    preview(slot);
    setMessage(`「${SLOT_NAMES[slot]}」を選びました。置きたいキーを押してください。`);
  };

  const pickSlot = (slot: number) => {
    if (drag.justDragged()) return;
    // 空のキーを先に選んでいたら、そこへ置く
    if (selection && "code" in selection && selectedSlot === null) place(slot, selection.code);
    else if (selectedSlot === slot) cancelSelection();
    else selectSlot(slot);
  };

  const pickKey = (code: string) => {
    if (drag.justDragged()) return;
    if (selectedCode === code) return cancelSelection();
    const reason = capRejectReason(code, kind);
    if (reason !== null) setMessage(reason);
    else if (selectedSlot !== null) place(selectedSlot, code);
    else selectKey(code);
  };

  // 絵にないキーは置き先にせず、選ぶだけ
  const pickExtra = (code: string) => {
    if (drag.justDragged()) return;
    if (selectedCode === code) cancelSelection();
    else selectKey(code);
  };

  const onDrop = (source: DragSource, target: DropTarget) => {
    const slot = "slot" in source ? source.slot : slotOf(source.code, keymapStore.get());
    if (slot === null) return;
    if (target.type === "key") place(slot, target.code);
    else if (target.type === "outside" && "code" in source) remove(slot);
  };
  const drag = useKeymapDrag(onDrop);

  const stopAll = () => {
    for (const off of sounding.current.values()) off();
    sounding.current.clear();
    setLit(new Set());
  };

  const stop = (codes: readonly string[]) => {
    for (const code of codes) {
      sounding.current.get(code)?.();
      sounding.current.delete(code);
    }
    setLit((current) => new Set([...current].filter((code) => !codes.includes(code))));
  };

  const light = (code: string) => setLit((current) => new Set(current).add(code));

  const onKeyDown = (event: KeyboardEvent) => {
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (IME_KEYS.test(event.key)) {
      if (!selection) return;
      handled();
      setMessage("日本語入力の切り替えに使うキーは、割り当てられません。");
      return;
    }
    if (event.code === "Escape" || event.key === "Escape") {
      if (drag.cancel()) {
        handled();
        setMessage("ドラッグを取りやめました。");
      } else if (selection) {
        handled();
        cancelSelection();
      }
      return;
    }
    // ⌘+Wなどのブラウザの操作は止めない
    if ((event.metaKey && event.key !== "Meta") || (event.ctrlKey && event.key !== "Control")) {
      if (event.key.toLowerCase() === "z" && !event.shiftKey && !event.altKey) {
        handled();
        undo();
      }
      return;
    }
    // ⌘を押している間は他のキーのkeyupが届かないことがあるので、先に消す
    if (event.key === "Meta") stopAll();
    const { code } = event;
    const lone = !event.repeat && code.startsWith("Shift");
    if (!event.repeat) loneShift.current = null;
    if (NAVIGATION.test(code)) {
      light(code);
      return;
    }
    const slot = slotOf(code, keymapStore.get());
    // 選んでいないときは、置いてあるキーだけを受け取る（F5などはそのまま使える）
    if (selection || slot !== null) handled();
    if (event.repeat) return;
    let on = keyboardStore.get().kind;
    if (on === "us" && (code === "IntlYen" || code === "IntlRo")) {
      on = "jis";
      keyboardStore.set({ ...keyboardStore.get(), kind: on });
      setMessage("JIS（日本語）のキーボードのようなので、絵を切り替えました。");
    }
    light(code);
    if (selection && lone) {
      loneShift.current = code;
      return;
    }
    if (selection) putOnPressed(code, on);
    else sound(code, slot);
  };

  const putOnPressed = (code: string, on: KeyboardKind) => {
    const reason = capRejectReason(code, on);
    if (reason !== null) setMessage(`${reason}ほかのキーを押してください（Escで取りやめ）。`);
    else if (code === selectedCode) cancelSelection();
    else if (selectedSlot !== null) place(selectedSlot, code, on);
    else selectKey(code);
  };

  const sound = (code: string, slot: number | null) => {
    const pitch = slot === null ? undefined : KEY_PITCHES[slot];
    if (!pitch) return;
    sounding.current.get(code)?.();
    sounding.current.set(code, engine.noteOn(pitch, notePart(editorStore.get())));
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === "Meta") stopAll();
    // Shiftは片方のkeyupが来ないことがあるので、shiftKeyがfalseなら両方離れたとみなす
    else stop(event.shiftKey ? [event.code] : [event.code, "ShiftLeft", "ShiftRight"]);
    if (loneShift.current !== event.code) return;
    loneShift.current = null;
    if (selection) putOnPressed(event.code, keyboardStore.get().kind);
  };

  const listeners = useRef({ onKeyDown, onKeyUp, stopAll });
  listeners.current = { onKeyDown, onKeyUp, stopAll };

  useEffect(() => {
    if (!opened) return;
    const down = (event: KeyboardEvent) => listeners.current.onKeyDown(event);
    const up = (event: KeyboardEvent) => listeners.current.onKeyUp(event);
    const blur = () => listeners.current.stopAll();
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
      listeners.current.stopAll();
    };
  }, [opened]);

  const reset = () => {
    setSelection(null);
    setMessage("");
    setHistory([]);
    drag.dispose();
  };

  const open = () => {
    // 押している間だけのキーは、この画面を開くと離したことにする
    runUiAction("keys-release");
    reset();
    setOpened(true);
    dialogRef.current?.showModal();
  };
  useUiAction("keymap", open);

  const view: KeymapViewProps = {
    keymap, kind, stagger, name, selectedSlot, selectedCode, lit,
    drag: drag.drag, start: drag.start, pickSlot, pickKey, pickExtra,
  };
  const carried = drag.drag?.source;
  const carriedSlot = carried === undefined ? null : "slot" in carried ? carried.slot : slotOf(carried.code, keymap);
  const carriedPitch = carriedSlot === null ? undefined : KEY_PITCHES[carriedSlot];

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => {
          // 閉じたあとにフォーカスが戻ると、次のSpaceが再生にならない
          if (event.detail !== 0) event.currentTarget.blur();
          open();
        }}
      >
        キー配置を変える
      </button>
      <dialog
        ref={dialogRef}
        className="keymap"
        aria-labelledby="keymap-title"
        onCancel={(event) => {
          if (drag.cancel()) event.preventDefault();
          else if (selection) {
            event.preventDefault();
            cancelSelection();
          }
        }}
        onClose={() => {
          setOpened(false);
          reset();
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="keymap-head">
          <h2 id="keymap-title">キー配置を変える</h2>
          <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
        </div>
        <p>音をキーボードのキーへドラッグします。音を押してから、置きたいキーを押しても置けます。</p>

        <div className="keymap-tools">
          <span role="group" aria-label="キーボードの種類">
            {KINDS.map((each) => (
              <button
                key={each.kind}
                type="button"
                aria-pressed={kind === each.kind}
                onClick={() => keyboardStore.set({ ...keyboardStore.get(), kind: each.kind })}
              >
                {each.label}
              </button>
            ))}
          </span>
          <span role="group" aria-label="キーのずれ方">
            {STAGGERS.map((each) => (
              <button
                key={each.stagger}
                type="button"
                aria-pressed={stagger === each.stagger}
                onClick={() => keyboardStore.set({ ...keyboardStore.get(), stagger: each.stagger })}
              >
                {each.label}
              </button>
            ))}
          </span>
          <span role="group" aria-label="よくある配置">
            {PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                title={preset.detail}
                aria-pressed={sameNotes(keymap, preset.keymap)}
                onClick={() => {
                  commit(applyPreset(keymapStore.get(), preset.keymap));
                  setSelection(null);
                  setMessage(`配置を切り替えました。${preset.detail}`);
                }}
              >
                {preset.name}
              </button>
            ))}
          </span>
          <span>
            <button type="button" disabled={history.length === 0} onClick={undo}>元に戻す</button>
            <button
              type="button"
              onClick={() => {
                commit(DEFAULT_KEYMAP);
                setSelection(null);
                setMessage("初期配置に戻しました。");
              }}
            >
              初期配置に戻す
            </button>
          </span>
        </div>

        <KeymapNotes {...view}>
          <div className="keymap-press" role="group" aria-label="上げ下げのキー">
            <span aria-hidden="true">上げ下げのキー</span>
            {PRESSES.map((each) => (
              <button
                key={each.press}
                type="button"
                aria-pressed={press === each.press}
                onClick={() => keyboardStore.set({ ...keyboardStore.get(), press: each.press })}
              >
                {each.label}
              </button>
            ))}
          </div>
        </KeymapNotes>
        <KeymapKeys {...view} />

        <div className="keymap-result">
          <p role="status">{message}</p>
          <button
            type="button"
            disabled={selectedSlot === null || keymap[selectedSlot] === null}
            onClick={() => selectedSlot !== null && remove(selectedSlot)}
          >
            キーから外す
          </button>
        </div>
        {/Win/.test(navigator.platform) && (
          <p className="keymap-note">
            WindowsでShiftを5回続けて押すと「固定キー機能」、右Shiftを8秒押し続けると「フィルターキー機能」の確認が出ます。出るときは、上げ下げを別のキーに置くか、Windowsの設定で切ってください。
          </p>
        )}

        {/* 指やマウスの下に出す名札。置き先の判定の邪魔をしない */}
        {drag.drag && carriedSlot !== null && (
          <div className="keymap-ghost" aria-hidden="true" style={{ left: drag.drag.x, top: drag.drag.y }}>
            {carriedPitch ? pitchName(carriedPitch) : SLOT_NAMES[carriedSlot]}
          </div>
        )}
      </dialog>
    </>
  );
}
