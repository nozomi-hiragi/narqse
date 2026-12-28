import { useEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Engine } from "../core/types";
import type { Song } from "../core/song";
import { clickedByKey } from "./blur";
import type { Act } from "./App";
import { shortKeys } from "../live/keyboards";
import "./pads.css";

/** コードとドラムのパッドの画面が、鍵盤のパネルから受け取るもの。 */
export interface PadsProps {
  song: Song;
  engine: Engine;
  act: Act;
  /** 「キーボードで弾く」がオンか。 */
  typing: boolean;
  /** 押している番号。 */
  held: ReadonlySet<number>;
  /** その番号を置いたキーの名前。 */
  keysOf(slot: number): string[];
  /** source は押している指やキーの名前。離すまで同じものを使う。 */
  press(source: string, slot: number): void;
  release(source: string): void;
}

export interface Pad {
  slot: number;
  name: string;
  /** 名前の下に小さく出す字。 */
  sub?: string;
  /** 選んでいるルート。 */
  selected?: boolean;
  /** 選んでいる低い音。 */
  bass?: boolean;
  /** 登録していない空き。押すと onEmpty を呼ぶ。 */
  empty?: boolean;
}

/** パッドの並び。マウス、指（同時にいくつでも）、Tabで選んでEnterかSpaceで弾ける。 */
export function PadGroup({ label, pads, typing, held, keysOf, press, release, onEmpty, className = "", children }: Pick<
  PadsProps, "typing" | "held" | "keysOf" | "press" | "release"
> & { label: string; pads: readonly Pad[]; onEmpty?(slot: number): void; className?: string; children?: ReactNode }) {
  const latest = useRef(release);
  latest.current = release;
  const sources = useRef(new Set<string>());
  useEffect(() => () => {
    for (const source of sources.current) latest.current(source);
  }, []);

  const begin = (source: string, pad: Pad) => {
    sources.current.add(source);
    press(source, pad.slot);
  };
  const end = (source: string) => {
    if (sources.current.delete(source)) release(source);
  };
  const endPointer = (event: ReactPointerEvent) => end(`pointer:${event.pointerId}`);
  const onKey = (pad: Pad) => (event: KeyboardEvent) => {
    if (pad.empty || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    if (event.type === "keyup") end(`button:${pad.slot}`);
    else if (!event.repeat) begin(`button:${pad.slot}`, pad);
  };

  return (
    <div className={`pads ${className}`} role="group" aria-label={label} data-typing={typing} onContextMenu={(event) => event.preventDefault()}>
      {children}
      {pads.map((pad) => {
        const keys = keysOf(pad.slot);
        return (
          <button
            key={pad.slot}
            type="button"
            className="pad"
            data-held={held.has(pad.slot)}
            data-empty={pad.empty}
            data-selected={pad.selected}
            data-bass={pad.bass}
            aria-pressed={pad.selected}
            aria-label={`${pad.name}${keys.length > 0 ? `、キー ${keys.join("・")}` : ""}`}
            onPointerDown={(event) => {
              if (event.button !== 0 || pad.empty) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              begin(`pointer:${event.pointerId}`, pad);
            }}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onLostPointerCapture={endPointer}
            // 押したあとにフォーカスが残ると、次のSpaceが再生にならない
            onMouseDown={(event) => {
              event.preventDefault();
              if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            }}
            onKeyDown={onKey(pad)}
            onKeyUp={onKey(pad)}
            onBlur={() => end(`button:${pad.slot}`)}
            onClick={(event) => {
              if (pad.empty) {
                onEmpty?.(pad.slot);
                return;
              }
              // 読み上げソフトからの操作は押しっぱなしにできないので、短く鳴らす
              if (!clickedByKey(event)) return;
              const source = `click:${pad.slot}`;
              begin(source, pad);
              setTimeout(() => end(source), 300);
            }}
          >
            <kbd aria-hidden="true">{shortKeys(keys)}</kbd>
            <b>{pad.name}</b>
            {pad.sub && <small>{pad.sub}</small>}
          </button>
        );
      })}
    </div>
  );
}
