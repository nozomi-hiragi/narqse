import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Engine } from "../core/types";
import { benderState, HOME, createBenderMotion } from "../live/bender";
import { slotKeys } from "../live/keyboards";
import { ACTIONS } from "../live/keymap";
import { KEY_SETS } from "../live/playKind";
import { BenderDialog } from "./BenderDialog";
import { BenderMeter } from "./BenderMeter";
import { playKindStore } from "./layoutState";
import { useStore } from "./store";
import { usePlayedKeymap } from "./useChords";
import { useUiAction } from "./uiActions";
import { benderStore, useBenderSettings } from "./useBender";
import { useKeyboardView, useKeyName } from "./useKeymap";
import "./bender.css";

/** 機能の中の「元の高さに戻す」の位置。 */
const RESET_ACTION = ACTIONS.findIndex(({ effect }) => effect.type === "reset");

/** カーソルを止められて、マウスやトラックパッドがある環境だけで使える。 */
const supported =
  typeof window !== "undefined" &&
  "requestPointerLock" in Element.prototype &&
  window.matchMedia("(any-pointer: fine)").matches;

/** 右クリックで終えた直後に、遅れて届くメニューも止める時間（ミリ秒）。 */
const MENU_GUARD_MS = 800;

interface Props {
  engine: Engine;
  /** 「キーボードで弾く」がオンか。オンの間は、キーの受け持ちをキー配置に任せる。 */
  typing: boolean;
}

/** ベンダー。弾いている音を、トラックパッドやマウスの縦と横の動きで変える。 */
export function BenderControl(props: Props) {
  const kind = useStore(playKindStore);
  if (!supported) return null;
  // ドラムには高さがないので、場所だけ残す
  if (kind === "drum") {
    return (
      <span className="bender">
        <button type="button" disabled title="ドラムでは使えません">ベンダー</button>
      </span>
    );
  }
  return <Bender {...props} />;
}

function Bender({ engine, typing }: Props) {
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState(HOME);
  const [failed, setFailed] = useState(false);
  const settings = useBenderSettings();
  // カーソルを止めている間のイベントは、全部ここに届く
  const area = useRef<HTMLSpanElement>(null);
  // イベントは描画を待たずに届くので、こちらを正とする
  const [motion] = useState(createBenderMotion);
  const latestTyping = useRef(typing);
  latestTyping.current = typing;
  const playKind = useStore(playKindStore);
  const keymap = usePlayedKeymap(playKind);
  const keyName = useKeyName();
  const { kind } = useKeyboardView();
  const resetCodes = typing ? slotKeys(keymap, KEY_SETS[playKind].actionBase + RESET_ACTION, kind) : ["Backspace"];

  const apply = () => {
    setPosition(motion.position());
    engine.setBender(benderState(benderStore.get(), motion.position()));
  };
  const reset = () => {
    motion.reset();
    apply();
  };
  /** 終えたあとは戻す手段が見えないので、元の音にしておく。 */
  const off = () => {
    motion.reset();
    setPosition(HOME);
    engine.setBender(null);
  };
  useUiAction("bender-reset", () => {
    if (document.pointerLockElement === area.current) reset();
  });

  const start = async () => {
    setFailed(false);
    try {
      // 古いブラウザは何も返さず、失敗を pointerlockerror で知らせる
      await area.current?.requestPointerLock();
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    const target = area.current;
    if (!target) return;
    let guardUntil = 0;
    const locked = () => document.pointerLockElement === target;
    const finish = () => {
      guardUntil = performance.now() + MENU_GUARD_MS;
      if (locked()) document.exitPointerLock();
    };
    const onLockChange = () => {
      setActive(locked());
      if (locked()) {
        setFailed(false);
        apply();
      } else off();
    };
    const onLockError = () => setFailed(true);
    const onMove = (event: MouseEvent) => {
      if (!locked()) return;
      motion.move(benderStore.get(), event.movementX, event.movementY, event.timeStamp);
      apply();
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!locked()) return;
      event.preventDefault();
      // Macでは、controlキーを押しながらのクリックも右クリック
      if (event.button === 2 || (event.button === 0 && event.ctrlKey)) finish();
      else if (event.button === 0) reset();
    };
    const onContextMenu = (event: MouseEvent) => {
      if (locked()) finish();
      else if (performance.now() > guardUntil) return;
      event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!locked() || document.querySelector("dialog[open]")) return;
      if (event.code === "Escape") {
        // このモードだけを終える。「キーボードで弾く」は続ける
        event.preventDefault();
        event.stopImmediatePropagation();
        finish();
      } else if (event.code === "Backspace" && !latestTyping.current && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const field = event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]");
        if (field) return;
        event.preventDefault();
        reset();
      }
    };
    document.addEventListener("pointerlockchange", onLockChange);
    document.addEventListener("pointerlockerror", onLockError);
    document.addEventListener("mousemove", onMove);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerlockchange", onLockChange);
      document.removeEventListener("pointerlockerror", onLockError);
      document.removeEventListener("mousemove", onMove);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKeyDown, true);
      if (locked()) document.exitPointerLock();
      off();
    };
  }, [engine, motion]);

  return (
    <span ref={area} className="bender">
      <button
        type="button"
        aria-pressed={active}
        data-hint="弾いた音の高さや響き方を、トラックパッドやマウスの動きで変えます。右クリックで終わります。"
        onClick={(event) => {
          // フォーカスが残ると、次のSpaceが再生にならない
          event.currentTarget.blur();
          if (active) document.exitPointerLock();
          else void start();
        }}
      >
        ベンダー
      </button>
      <BenderDialog />
      <span className="bender-error" role="status">
        {failed && "カーソルを止められませんでした。少し待って、もう一度押してください"}
      </span>
      {active &&
        createPortal(
          <BenderMeter settings={settings} position={position} resetKey={resetCodes.map(keyName).join(" / ") || null} />,
          document.body,
        )}
    </span>
  );
}
