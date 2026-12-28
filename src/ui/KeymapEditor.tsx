import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { DRUM_SHORT_NAMES, EXAMPLE_SONG, isBlackKey, KEY_PITCHES, solfege } from "../core/song";
import type { Engine } from "../core/types";
import { createChordPlayer } from "../live/chordPlayer";
import { chordAt, chordName, chordPitches } from "../live/chords";
import { getLiveInput } from "../live/liveInput";
import { capRejectReason, slotKeys, type KeyboardKind, type Stagger } from "../live/keyboards";
import type { PressMode } from "../live/keyInput";
import {
  ACTIONS, applyPreset, isPreset, moveKey, NOTE_SLOTS, PRESETS, putSlot, removeKey, removeSlot,
  sameKeymap, SLOT_NAMES, slotOf, type Keymap,
} from "../live/keymap";
import { createPlayer } from "../live/player";
import { drumOf, KEY_SETS, MY_CHORD_BASE, PLAY_KIND_NAMES, PLAY_KINDS, type PlayKind } from "../live/playKind";
import { KeymapKeys, KeymapNotes, type KeyInfo, type KeymapViewProps } from "./KeymapBoard";
import { sectionStore, notePart, playKindStore } from "./layoutState";
import { useStore } from "./store";
import { runUiAction } from "./uiActions";
import { chordStore, useChords } from "./useChords";
import { keyboardStore, keymapStores, useKeyboardView, useKeymap, useKeyName } from "./useKeymap";
import { useKeymapDrag, type DragSource, type DropTarget } from "./useKeymapDrag";
import { isMac } from "./useShortcuts";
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

const FUNCTION_KEY = /^F\d+$/;

/** 弾き方ごとの言い方。what は置くものの呼び名。 */
const TEXTS: Record<PlayKind, { intro: string; what: string }> = {
  note: {
    intro: "音をキーボードのキーへドラッグします。音を押してから、置きたいキーを押しても置けます。同じ音はいくつものキーに置けます。",
    what: "音や機能",
  },
  chord: {
    intro: "コードをキーボードのキーへドラッグします。コードを押してから、置きたいキーを押しても置けます。同じコードはいくつものキーに置けます。ここで変えるのは「曲に合うコード」のキーです。「コードを選ぶ」のキーは決まっています。",
    what: "コードや機能",
  },
  drum: {
    intro: "ドラムの音をキーボードのキーへドラッグします。音を押してから、置きたいキーを押しても置けます。同じ音はいくつものキーに置けます。",
    what: "音",
  },
};

/** 選んでいるもの。音や機能か、キー（空のキーも選べる）。 */
type Selection = { slot: number } | { code: string } | null;

interface EditorProps {
  engine: Engine;
  /** Escで先に取りやめるものがあれば、取りやめてtrueを返す関数を入れておく。 */
  cancelRef: RefObject<(() => boolean) | null>;
}

/** キー配置を変える部品。画面に出ている間は、押したキーを配置に使う。 */
export function KeymapEditor(props: EditorProps) {
  const current = useStore(playKindStore);
  // ここでの切り替えは、鍵盤の弾き方を変えない
  const [kind, setKind] = useState(current);
  useEffect(() => {
    if (kind === "drum") getLiveInput()?.warm([]);
  }, [kind]);
  return (
    <div className="keymap" onContextMenu={(event) => event.preventDefault()}>
      <div className="part-switch" role="group" aria-label="弾き方">
        {PLAY_KINDS.map((each) => (
          <button key={each} type="button" aria-pressed={kind === each} onClick={() => setKind(each)}>
            {PLAY_KIND_NAMES[each]}
          </button>
        ))}
      </div>
      <KindEditor key={kind} playKind={kind} {...props} />
    </div>
  );
}

function KindEditor({ engine, cancelRef, playKind }: EditorProps & { playKind: PlayKind }) {
  const keys = KEY_SETS[playKind];
  const store = keymapStores[playKind];
  const book = useChords();
  const keymap = useKeymap(playKind);
  const { kind, stagger, press } = useKeyboardView();
  const name = useKeyName();
  const [selection, setSelection] = useState<Selection>(null);
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<readonly Keymap[]>([]);
  const [lit, setLit] = useState<ReadonlySet<string>>(new Set());
  /** パソコンのキーでの試し弾き。同じ音を重ねて押しても、演奏中と同じように1つの音にする。 */
  const [player] = useState(() =>
    createPlayer({
      engine,
      // 記録しないので、曲と置き場所は使わない
      getSong: () => EXAMPLE_SONG,
      isRecording: () => false,
      getPart: () => notePart(sectionStore.get()),
      place: () => {},
      onChange: () => {},
    }),
  );
  const [chords] = useState(() => createChordPlayer(player, () => {}));
  /** その番号のコード。 */
  const chordOf = (slot: number) => chordAt(chordStore.get(), slot);
  const actionOfSlot = (slot: number) => ACTIONS[slot - keys.actionBase];

  const slotName = (slot: number): string => {
    if (playKind === "note") return SLOT_NAMES[slot]!;
    const action = actionOfSlot(slot);
    if (action) return action.name;
    if (playKind === "drum") return DRUM_SHORT_NAMES[drumOf(slot)!];
    const chord = chordAt(book, slot);
    return chord ? chordName(chord, book.key) : `空き${slot - MY_CHORD_BASE + 1}`;
  };

  const info: KeyInfo = {
    actionBase: keys.actionBase,
    name: slotName,
    label(slot): ReactNode {
      const action = actionOfSlot(slot);
      if (action) return <b>{action.short}</b>;
      const pitch = KEY_PITCHES[slot];
      if (playKind === "note") return <b>{solfege(pitch!)}<small>{pitch}</small></b>;
      return <b data-word="">{slotName(slot)}</b>;
    },
    tone(slot) {
      if (actionOfSlot(slot)) return { "data-action": true };
      if (playKind === "note") {
        const pitch = KEY_PITCHES[slot]!;
        return { "data-octave": pitch.at(-1), "data-black": isBlackKey(pitch) };
      }
      // data-octave は色の番号として使い回す。コードは上の段と下の段、ドラムは音ごとに分ける
      return { "data-octave": String(playKind === "drum" ? 3 + (slot % 4) : slot < MY_CHORD_BASE ? 3 : 4) };
    },
  };

  /** 選んだ音を1回鳴らす。 */
  const preview = (slot: number) => {
    if (actionOfSlot(slot)) return;
    if (playKind === "drum") {
      engine.hitDrum(drumOf(slot)!);
      return;
    }
    const chord = playKind === "chord" ? chordOf(slot) : null;
    const pitches = playKind === "note" ? [KEY_PITCHES[slot]!] : chord ? chordPitches(chord) : [];
    for (const pitch of pitches) engine.previewNote(pitch, notePart(sectionStore.get()));
  };

  /** 選んでいるときに押したShift。Shift+Tabに使うことがあるので、単独で離したときに置く。 */
  const loneShift = useRef<string | null>(null);

  const selectedSlot = selection === null ? null : "slot" in selection ? selection.slot : slotOf(selection.code, keymap);
  const selectedCode = selection !== null && "code" in selection ? selection.code : null;
  const keysOf = (slot: number, map: Keymap = store.get()) => slotKeys(map, slot, keyboardStore.get().kind);
  const selectedCodes = new Set(
    selection === null ? [] : "code" in selection ? [selection.code] : keysOf(selection.slot, keymap),
  );
  /** F キーの注意は、置いてあるか選んでいるときだけ出す。 */
  const functionKeys = [...Object.keys(keymap), ...selectedCodes].some((code) => FUNCTION_KEY.test(code));

  const commit = (next: Keymap) => {
    const previous = store.get();
    if (sameKeymap(previous, next)) return;
    setHistory((list) => [...list, previous]);
    store.set(next);
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    store.set(previous);
    setSelection(null);
    setMessage("1つ前の配置に戻しました。");
  };

  /** 置けないキーなら、理由を知らせてtrue。 */
  const rejected = (code: string, on: KeyboardKind) => {
    const reason = capRejectReason(code, on);
    if (reason !== null) setMessage(reason);
    return reason !== null;
  };

  const already = (slot: number, code: string) => `「${slotName(slot)}」は ${name(code)} のキーにもう置いてあります。`;

  /** 音や機能をキーに足す。 */
  const place = (slot: number, code: string, on: KeyboardKind = keyboardStore.get().kind) => {
    if (rejected(code, on)) return;
    const before = store.get();
    if (slotOf(code, before) === slot) {
      setMessage(already(slot, code));
      return;
    }
    const { keymap: next, replaced } = putSlot(before, slot, code);
    commit(next);
    setSelection(null);
    let text = `「${slotName(slot)}」を ${name(code)} に${keysOf(slot, before).length > 0 ? "足しました" : "置きました"}。`;
    if (replaced !== null) {
      const old = `「${slotName(replaced)}」`;
      text += keysOf(replaced, next).length > 0
        ? `${old}と置き換えました（ほかのキーに残っています）。`
        : `${old}と置き換えたので、${old}のキーはなくなりました。`;
    }
    setMessage(text);
  };

  /** 置いてあるキーから、ほかのキーへ移す。 */
  const move = (from: string, to: string, on: KeyboardKind = keyboardStore.get().kind) => {
    const before = store.get();
    const slot = slotOf(from, before);
    if (slot === null || from === to || rejected(to, on)) return;
    if (slotOf(to, before) === slot) {
      setMessage(already(slot, to));
      return;
    }
    const { keymap: next, swapped } = moveKey(before, from, to);
    commit(next);
    setSelection(null);
    setMessage(
      swapped === null
        ? `「${slotName(slot)}」を ${name(from)} から ${name(to)} へ移しました。`
        : `入れ替えました。${name(to)} が「${slotName(slot)}」、${name(from)} が「${slotName(swapped)}」です。`,
    );
  };

  const removeFromKey = (code: string) => {
    const slot = slotOf(code, store.get());
    if (slot === null) return;
    const next = removeKey(store.get(), code);
    commit(next);
    setSelection(null);
    const rest = keysOf(slot, next).length > 0 ? "ほかのキーには残っています。" : "";
    setMessage(`${name(code)} のキーから「${slotName(slot)}」を外しました。${rest}`);
  };

  const removeFromAll = (slot: number) => {
    const count = keysOf(slot).length;
    commit(removeSlot(store.get(), slot));
    setSelection(null);
    setMessage(`「${slotName(slot)}」を${count > 1 ? "全部の" : ""}キーから外しました。`);
  };

  const cancelSelection = () => {
    setSelection(null);
    setMessage("選ぶのを取りやめました。");
  };

  const selectSlot = (slot: number) => {
    setSelection({ slot });
    preview(slot);
    const count = keysOf(slot).length;
    const hint = count === 0 ? "" : `外すには「${count > 1 ? "全部の" : ""}キーから外す」を押します。`;
    setMessage(`「${slotName(slot)}」を選びました。置きたいキーを押してください。${hint}`);
  };

  const selectKey = (code: string) => {
    const slot = slotOf(code, store.get());
    setSelection({ code });
    if (slot === null) {
      setMessage(`${name(code)} のキーを選びました。置きたい${TEXTS[playKind].what}を押してください。`);
      return;
    }
    preview(slot);
    setMessage(`${name(code)} の「${slotName(slot)}」を選びました。移す先のキーを押すか、「キーから外す」を押します。`);
  };

  const pickSlot = (slot: number) => {
    if (drag.justDragged()) return;
    // 空のキーを先に選んでいたら、そこへ置く
    if (selectedCode !== null && selectedSlot === null) place(slot, selectedCode);
    else if (selectedSlot === slot) cancelSelection();
    else selectSlot(slot);
  };

  /** 選んでいるものを、キー（画面か実物）へ。 */
  const putOn = (code: string, on: KeyboardKind) => {
    if (selectedCode === code) cancelSelection();
    else if (selection && "slot" in selection) place(selection.slot, code, on);
    else if (selectedCode !== null && selectedSlot !== null) move(selectedCode, code, on);
    else selectKey(code);
  };

  const pickKey = (code: string) => {
    if (drag.justDragged()) return;
    if (selectedCode === code || !rejected(code, kind)) putOn(code, kind);
  };

  // 絵にないキーは置き先にせず、選ぶだけ
  const pickExtra = (code: string) => {
    if (drag.justDragged()) return;
    if (selectedCode === code) cancelSelection();
    else selectKey(code);
  };

  const onDrop = (source: DragSource, target: DropTarget) => {
    if ("slot" in source) {
      if (target.type === "key") place(source.slot, target.code);
    } else if (target.type === "key") move(source.code, target.code);
    else if (target.type === "outside") removeFromKey(source.code);
  };
  const drag = useKeymapDrag(onDrop);

  const stopAll = () => {
    chords.releaseAll();
    player.releaseAll();
    setLit(new Set());
  };

  const stop = (codes: readonly string[]) => {
    for (const code of codes) {
      player.release(code);
      chords.release(code);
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
    // Alt+F4などは通す
    if (event.altKey && FUNCTION_KEY.test(code)) return;
    const lone = !event.repeat && code.startsWith("Shift");
    if (!event.repeat) loneShift.current = null;
    if (NAVIGATION.test(code)) {
      light(code);
      return;
    }
    const slot = slotOf(code, store.get());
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
    else putOn(code, on);
  };

  /** 試し弾き。機能のキーは鳴らさない。 */
  const sound = (code: string, slot: number | null) => {
    if (slot === null || actionOfSlot(slot)) return;
    if (playKind === "drum") {
      engine.hitDrum(drumOf(slot)!);
    } else if (playKind === "chord") {
      const chord = chordOf(slot);
      if (chord) chords.press(code, slot, chordPitches(chord));
    } else {
      player.release(code);
      player.press(code, KEY_PITCHES[slot]!);
    }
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
    // 押している間だけのキーは、ここを開くと離したことにする
    runUiAction("keys-release");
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
  }, []);

  useEffect(() => {
    cancelRef.current = () => {
      if (drag.cancel()) return true;
      if (!selection) return false;
      cancelSelection();
      return true;
    };
    return () => {
      cancelRef.current = null;
    };
  });

  const view: KeymapViewProps = {
    info, keymap, kind, stagger, name, selectedSlot, selectedCodes, lit,
    drag: drag.drag, start: drag.start, pickSlot, pickKey, pickExtra,
  };
  const carried = drag.drag?.source;
  const carriedSlot = carried === undefined ? null : "slot" in carried ? carried.slot : slotOf(carried.code, keymap);
  /** 「キーから外す」で外れる数。キーを選んでいればそのキーだけ、音を選んでいれば全部のキー。 */
  const removeCount = selectedSlot === null ? 0 : selectedCode !== null ? 1 : keysOf(selectedSlot, keymap).length;

  return (
    <>
      <p>{TEXTS[playKind].intro}</p>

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
        {playKind === "note" && (
          <span role="group" aria-label="よくある配置">
            {PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                title={preset.detail}
                aria-pressed={isPreset(keymap, preset.keymaps[kind])}
                onClick={() => {
                  const before = store.get();
                  const next = applyPreset(before, preset.keymaps[kind]);
                  commit(next);
                  setSelection(null);
                  const lost = ACTIONS.filter((_, index) => {
                    const slot = NOTE_SLOTS + index;
                    return keysOf(slot, before).length > 0 && keysOf(slot, next).length === 0;
                  }).map((action) => `「${action.name}」`);
                  const note = lost.length > 0 ? `${lost.join("")}のキーはなくなりました。` : "";
                  setMessage(`配置を切り替えました。${preset.detail}。${note}`);
                }}
              >
                {preset.name}
              </button>
            ))}
          </span>
        )}
        <span>
          <button type="button" disabled={history.length === 0} onClick={undo}>元に戻す</button>
          <button
            type="button"
            onClick={() => {
              commit(keys.defaults);
              setSelection(null);
              setMessage("初期配置に戻しました。");
            }}
          >
            初期配置に戻す
          </button>
        </span>
      </div>

      {/* ドラムには高さがないので、上げ下げのキーの効き方は出さない */}
      <KeymapNotes {...view} playKind={playKind}>
        {playKind !== "drum" && (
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
        )}
      </KeymapNotes>
      <KeymapKeys {...view} />

      <div className="keymap-result">
        <p role="status">{message}</p>
        <button
          type="button"
          disabled={removeCount === 0}
          onClick={() => {
            if (selectedCode !== null) removeFromKey(selectedCode);
            else if (selectedSlot !== null) removeFromAll(selectedSlot);
          }}
        >
          {removeCount > 1 ? "全部のキーから外す" : "キーから外す"}
        </button>
      </div>
      {playKind !== "drum" && /Win/.test(navigator.platform) && (
        <p className="keymap-note">
          WindowsでShiftを5回続けて押すと「固定キー機能」、右Shiftを8秒押し続けると「フィルターキー機能」の確認が出ます。出るときは、上げ下げを別のキーに置くか、Windowsの設定で切ってください。
          {functionKeys && "F11とF12は、ブラウザによっては全画面表示や開発者ツールが開きます。"}
        </p>
      )}

      {isMac && functionKeys && (
        <p className="keymap-note">
          MacのF1〜F12は、fnキーを押しながら押します。いつも使うなら、システム設定の「キーボード」で「F1、F2などのキーを標準のファンクションキーとして使用」をオンにします。F11は「デスクトップを表示」に使われるため、届かないことがあります。
        </p>
      )}

      {/* 指やマウスの下に出す名札。置き先の判定の邪魔をしない */}
      {drag.drag && carriedSlot !== null && (
        <div className="keymap-ghost" aria-hidden="true" style={{ left: drag.drag.x, top: drag.drag.y }}>
          {slotName(carriedSlot)}
        </div>
      )}
    </>
  );
}
