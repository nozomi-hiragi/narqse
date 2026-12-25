import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Engine } from "../core/types";
import { BEND_RANGES, bendLabel, DEFAULT_BEND_RANGE, moveBend, type BendRange } from "../live/bend";
import { ACTIONS, NOTE_SLOTS } from "../live/keymap";
import { createStore, useStore } from "./store";
import { useUiAction } from "./uiActions";
import { useKeymap, useKeyName } from "./useKeymap";
import "./bend.css";

/** キー配置の中の「元の高さに戻す」の番号。 */
const RESET_SLOT = NOTE_SLOTS + ACTIONS.findIndex(({ effect }) => effect.type === "reset");

const rangeStore = createStore<BendRange>(DEFAULT_BEND_RANGE, "narqse:bend-range", (text) => {
  const found = BEND_RANGES.find((range) => String(range) === text);
  return found ? `${found}` : null;
});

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

/** 弾いている音の高さを、トラックパッドやマウスの上下でずらす（ピッチベンド）。 */
export function BendControl(props: Props) {
  return supported ? <Bend {...props} /> : null;
}

function Bend({ engine, typing }: Props) {
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState(0);
  const [failed, setFailed] = useState(false);
  const range = useStore(rangeStore);
  // カーソルを止めている間のイベントは、全部ここに届く
  const area = useRef<HTMLSpanElement>(null);
  // イベントは描画を待たずに届くので、refを正とする
  const current = useRef(0);
  const latestTyping = useRef(typing);
  latestTyping.current = typing;
  const keymap = useKeymap();
  const keyName = useKeyName();
  const resetCode = typing ? keymap[RESET_SLOT] : "Backspace";

  const change = (next: number) => {
    if (next === current.current) return;
    current.current = next;
    setPosition(next);
    engine.setBend(next * Number(rangeStore.get()));
  };
  useUiAction("bend-reset", () => change(0));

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
      if (locked()) setFailed(false);
      // 終えたあとは戻す手段が見えないので、元の高さにしておく
      else change(0);
    };
    const onLockError = () => setFailed(true);
    const onMove = (event: MouseEvent) => {
      if (locked()) change(moveBend(current.current, event.movementY));
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!locked()) return;
      event.preventDefault();
      // Macでは、controlキーを押しながらのクリックも右クリック
      if (event.button === 2 || (event.button === 0 && event.ctrlKey)) finish();
      else if (event.button === 0) change(0);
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
        change(0);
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
      change(0);
    };
  }, [engine]);

  return (
    <span ref={area} className="bend">
      <button
        type="button"
        aria-pressed={active}
        data-hint="弾いた音の高さを、トラックパッドやマウスの上下でなめらかにずらします。右クリックで終わります。"
        onClick={(event) => {
          // フォーカスが残ると、次のSpaceが再生にならない
          event.currentTarget.blur();
          if (active) document.exitPointerLock();
          else void start();
        }}
      >
        音をずらす
      </button>
      <select
        aria-label="音をずらす幅"
        data-hint="いちばん上や下まで動かしたときに、音がどれだけずれるかを選びます。"
        value={range}
        onChange={(event) => {
          rangeStore.set(event.currentTarget.value as BendRange);
          event.currentTarget.blur();
        }}
      >
        {BEND_RANGES.map((value) => (
          <option key={value} value={value}>
            {value === 12 ? "±1オクターブ" : `±${value}半音`}
          </option>
        ))}
      </select>
      <span className="bend-error" role="status">
        {failed && "カーソルを止められませんでした。少し待って、もう一度押してください"}
      </span>
      {active && createPortal(<Meter position={position} range={Number(range)} resetKey={resetCode ? keyName(resetCode) : null} />, document.body)}
    </span>
  );
}

function Meter({ position, range, resetKey }: { position: number; range: number; resetKey: string | null }) {
  return (
    <div className="bend-meter" role="group" aria-label="音をずらすモード">
      <div className="bend-scale" aria-hidden="true">
        <span>高い</span>
        <div className="bend-track">
          <div
            className="bend-fill"
            style={{ top: `${50 - Math.max(0, position) * 50}%`, bottom: `${50 + Math.min(0, position) * 50}%` }}
          />
          <div className="bend-knob" style={{ top: `${50 - position * 50}%` }} />
        </div>
        <span>低い</span>
      </div>
      <div>
        <p className="bend-value">
          {bendLabel(position * range)}<small>半音</small>
        </p>
        <ul>
          <li><b>上下に動かす</b>高さをずらす</li>
          <li><b>左クリック{resetKey && ` / ${resetKey}`}</b>元の高さに戻す</li>
          <li><b>右クリック / Esc</b>終わる</li>
        </ul>
        <p className="bend-note">ずれは「弾いた音を記録」には残りません</p>
      </div>
    </div>
  );
}
