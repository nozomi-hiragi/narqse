import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ACTIONS, keymapGuide, NOTE_SLOTS, slotOf, type Keymap } from "../live/keymap";
import type { PressMode } from "../live/keyInput";
import {
  assignStroke,
  defaultShortcuts,
  MAX_STROKES,
  ownerOf,
  removeStroke,
  resetCommand,
  SHORTCUT_COMMANDS,
  strokeLabel,
  strokeOf,
  strokeProblem,
  strokeWarning,
  type CommandId,
} from "../live/shortcuts";
import { PagesDialog, type DialogPage } from "./PagesDialog";
import { runUiAction } from "./uiActions";
import { keymapStore, useKeyboardView, useKeymap, useKeyName } from "./useKeymap";
import { isMac, shortcutsStore, useShortcuts } from "./useShortcuts";
import "./settings.css";

const commandName = (id: CommandId) => SHORTCUT_COMMANDS.find((command) => command.id === id)!.name;
const label = (stroke: string) => strokeLabel(stroke, isMac);

/** 書き換える場所。indexが今の数と同じなら、キーを足す。 */
interface Place {
  id: CommandId;
  index: number;
}

/** 押されたキー。performsは、「キーボードで弾く」でも使うか。 */
interface Pressed extends Place {
  stroke: string;
  performs: boolean;
}

/** 使ったキーの残り（押しっぱなしとkeyup）が、ボタンや曲の操作に届かないようにする。 */
function swallow(code: string) {
  const down = (event: KeyboardEvent) => {
    if (event.code !== code) return;
    // keyupを取りこぼしていたら、新しく押した分は通す
    if (!event.repeat) return stop();
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const up = (event: KeyboardEvent) => {
    if (event.code !== code) return;
    event.preventDefault();
    stop();
  };
  const stop = () => {
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
  };
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
}

/** ショートカットキーを変える途中の状態。閉じるときと項目を替えるときに clear する。 */
function useShortcutEditor() {
  const [waiting, setWaiting] = useState<Place | null>(null);
  /** ほかの操作が使っていて、移すか聞いているキー。 */
  const [conflict, setConflict] = useState<Pressed | null>(null);
  const [message, setMessage] = useState("");
  /** 押したボタンが消えるときに、フォーカスを移す行。 */
  const refocus = useRef<CommandId | null>(null);

  useEffect(() => {
    if (refocus.current === null) return;
    document.querySelector<HTMLElement>(`[data-shortcut="${refocus.current}"] button`)?.focus();
    refocus.current = null;
  });

  const clear = () => {
    setWaiting(null);
    setConflict(null);
    setMessage("");
  };

  const assign = ({ id, index, stroke, performs }: Pressed) => {
    const before = shortcutsStore.get();
    const other = ownerOf(before, stroke);
    shortcutsStore.set(assignStroke(before, id, index, stroke));
    setConflict(null);
    setMessage(
      [
        other !== null && other !== id ? `「${commandName(other)}」から外しました。` : "",
        `「${commandName(id)}」を ${label(stroke)} にしました。`,
        strokeWarning(stroke, isMac) ?? "",
        performs ? "「キーボードで弾く」の間は、演奏に使います。" : "",
      ].join(""),
    );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (waiting === null) return;
    if (event.key === "Tab") {
      clear();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    const stroke = strokeOf(event);
    if (stroke === null) return;
    swallow(event.code);
    if (event.key === "Escape") {
      setWaiting(null);
      setMessage("取りやめました。");
      return;
    }
    const problem = strokeProblem(stroke, isMac);
    if (problem !== null) {
      setMessage(`${problem}ほかのキーを押してください（Escで取りやめ）。`);
      return;
    }
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
    const pressed = { ...waiting, stroke, performs: plain && slotOf(event.code, keymapStore.get()) !== null };
    setWaiting(null);
    const other = ownerOf(shortcutsStore.get(), stroke);
    if (other === null || other === waiting.id) return assign(pressed);
    setConflict(pressed);
    setMessage(`${label(stroke)} は「${commandName(other)}」で使っています。`);
  };

  const latest = useRef(onKeyDown);
  latest.current = onKeyDown;
  const active = waiting !== null;
  useEffect(() => {
    if (!active) return;
    const down = (event: KeyboardEvent) => latest.current(event);
    // 入力待ちのボタン以外を押したら取りやめる
    const click = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest("[data-waiting]"))) clear();
    };
    window.addEventListener("keydown", down, true);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      document.removeEventListener("click", click, true);
    };
  }, [active]);

  return {
    waiting,
    conflict,
    message,
    clear,
    start(place: Place) {
      setWaiting(place);
      setConflict(null);
      setMessage("");
    },
    move() {
      if (!conflict) return;
      refocus.current = conflict.id;
      assign(conflict);
    },
    abandon() {
      refocus.current = conflict?.id ?? null;
      clear();
    },
    remove(id: CommandId, index: number) {
      const stroke = shortcutsStore.get()[id][index]!;
      refocus.current = id;
      shortcutsStore.set(removeStroke(shortcutsStore.get(), id, index));
      clear();
      setMessage(`「${commandName(id)}」の ${label(stroke)} を外しました。`);
    },
    reset(id: CommandId) {
      const { shortcuts, taken } = resetCommand(shortcutsStore.get(), id, isMac);
      refocus.current = id;
      shortcutsStore.set(shortcuts);
      clear();
      const lost = taken.map((each) => `「${commandName(each.id)}」の ${label(each.stroke)} は外れました。`);
      setMessage([`「${commandName(id)}」を初期値に戻しました。`, ...lost].join(""));
    },
    resetAll() {
      shortcutsStore.set(defaultShortcuts(isMac));
      clear();
      setMessage("ぜんぶ初期値に戻しました。");
    },
  };
}

type Editor = ReturnType<typeof useShortcutEditor>;

function ShortcutsPage({ editor }: { editor: Editor }) {
  const shortcuts = useShortcuts();
  const defaults = defaultShortcuts(isMac);
  const { waiting, conflict } = editor;
  return (
    <>
      <p>キーのボタンを押してから、使いたいキーを押すと変えられます。取りやめるにはEscを押します。</p>
      <ul className="settings-keys">
        {SHORTCUT_COMMANDS.map(({ id, name }) => {
          const strokes = shortcuts[id];
          // 空きがあれば、足すボタンの場所を1つ
          const places = strokes.length < MAX_STROKES ? [...strokes, null] : strokes;
          return (
            <li key={id} data-shortcut={id}>
              <span className="settings-name">{name}</span>
              <span className="settings-strokes">
                {strokes.length === 0 && <span className="settings-none">なし</span>}
                {places.map((stroke, index) => {
                  const active = waiting?.id === id && waiting.index === index;
                  return (
                    <span key={index} className="settings-stroke">
                      <button
                        type="button"
                        className={stroke === null ? "settings-add" : "settings-key"}
                        data-waiting={active || undefined}
                        aria-label={
                          active ? undefined : stroke === null ? `${name}のキーを足す` : `${name}の ${label(stroke)} を変える`
                        }
                        onClick={() => editor.start({ id, index })}
                      >
                        {active ? "キーを押してください…" : stroke === null ? "＋" : label(stroke)}
                      </button>
                      {stroke !== null && (
                        <button
                          type="button"
                          className="settings-remove"
                          aria-label={`${name}の ${label(stroke)} を外す`}
                          onClick={() => editor.remove(id, index)}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  );
                })}
                {strokes.join(" ") !== defaults[id].join(" ") && (
                  <button type="button" aria-label={`${name}を初期値に戻す`} onClick={() => editor.reset(id)}>
                    初期値に戻す
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="settings-result">
        <p role="status">{editor.message}</p>
        {conflict && (
          <div>
            <button type="button" autoFocus onClick={editor.move}>こちらに移す</button>
            <button type="button" onClick={editor.abandon}>やめる</button>
          </div>
        )}
      </div>
      <button type="button" onClick={editor.resetAll}>ぜんぶ初期値に戻す</button>
      <FixedKeys />
    </>
  );
}

type Fixed = { action: string; keys: readonly (readonly string[])[] };

function fixedGroups(
  keymap: Keymap,
  name: (code: string) => string,
  press: PressMode,
): readonly { title: string; rows: readonly Fixed[] }[] {
  const shift = isMac ? "⇧" : "Shift";
  return [
    {
      title: "どこでも",
      rows: [
        { action: "ヘルプなどの画面を閉じる", keys: [["Esc"]] },
        { action: "テンポの数値を決める", keys: [["Enter"]] },
        { action: "打ちかけのテンポの数値を取り消す", keys: [["Esc"]] },
      ],
    },
    {
      title: "マス目",
      rows: [
        { action: "次のマス目や部品へ移る", keys: [["Tab"]] },
        { action: "マスを移動する", keys: [["↑"], ["↓"], ["←"], ["→"]] },
        { action: "音を入れる・消す", keys: [["Enter"], ["Space"]] },
        { action: "メロディの音符を長くする", keys: [[shift, "→"]] },
        { action: "メロディの音符を短くする", keys: [[shift, "←"]] },
      ],
    },
    {
      title: "キーボードで弾く（キーボードで弾くモードがオンのとき）",
      rows: [
        ...(keymapGuide(keymap, name)?.map(({ keys, sound }) => ({
          action: `${sound}を弾く`,
          keys: keys.map((key) => [key]),
        })) ?? [{ action: "弾く", keys: [["画面の鍵盤に出ている文字のキー"]] }]),
        ...ACTIONS.flatMap(({ name: action, effect }, index) => {
          const code = keymap[NOTE_SLOTS + index];
          const held = press === "hold" && effect.type === "shift" ? "（押している間）" : "";
          return code ? [{ action: `${action}${held}`, keys: [[name(code)]] }] : [];
        }),
        { action: "モードを終える", keys: [["Esc"]] },
      ],
    },
    {
      title: "ベンダー（ベンダーがオンのとき）",
      rows: [
        { action: "音を変える", keys: [["マウスを上下左右へ"]] },
        { action: "元の音に戻す", keys: [["左クリック"], [isMac ? "⌫ delete" : "Backspace"]] },
        { action: "ベンダーを終える", keys: [["右クリック"], ["Esc"]] },
      ],
    },
    {
      title: "画面の鍵盤",
      rows: [{ action: "Tabで選んだ鍵を鳴らす（押している間）", keys: [["Enter"], ["Space"]] }],
    },
  ];
}

function FixedKeys() {
  const keymap = useKeymap();
  const name = useKeyName();
  const { press } = useKeyboardView();
  return (
    <details className="settings-fixed">
      <summary>変えられないキー</summary>
      {fixedGroups(keymap, name, press).map((group) => (
        <table key={group.title}>
          <caption>{group.title}</caption>
          <thead>
            <tr>
              <th scope="col">操作</th>
              <th scope="col">キー</th>
            </tr>
          </thead>
          <tbody>
            {group.rows.map((row) => (
              <tr key={row.action}>
                <th scope="row">{row.action}</th>
                <td>
                  {row.keys.map((combo, index) => (
                    <span key={index}>
                      {index > 0 && " / "}
                      <span className="help-combo">
                        {combo.map((key, at) => (
                          <span key={key}>
                            {at > 0 && "+"}
                            <kbd>{key}</kbd>
                          </span>
                        ))}
                      </span>
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </details>
  );
}

function KeyboardPage() {
  const keymap = useKeymap();
  const name = useKeyName();
  const guide = keymapGuide(keymap, name);
  const change = (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest("dialog")?.close();
    runUiAction("keymap");
  };
  return (
    <>
      <p>パソコンのキーを鍵盤にして弾くときの、キーの置き場所です。</p>
      {guide ? (
        <ul className="settings-guide">
          {guide.map(({ keys, sound }) => (
            <li key={sound}>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
              {sound}
            </li>
          ))}
        </ul>
      ) : (
        <p>自分で変えた配置です。</p>
      )}
      <button type="button" aria-haspopup="dialog" onClick={change}>キー配置を変える…</button>
    </>
  );
}

/** 設定の画面。項目は pages に足すと増える。 */
export function SettingsDialog() {
  const editor = useShortcutEditor();
  const pages: readonly DialogPage[] = [
    { id: "shortcuts", title: "ショートカットキー", action: "shortcuts", content: <ShortcutsPage editor={editor} /> },
    { id: "keyboard", title: "キーボードで弾く", content: <KeyboardPage /> },
  ];
  return (
    <PagesDialog
      id="settings"
      title="設定"
      action="settings"
      pages={pages}
      onCancel={() => {
        if (!editor.waiting && !editor.conflict) return true;
        editor.abandon();
        return false;
      }}
      onClose={editor.clear}
    />
  );
}
