import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { isBlackKey, KEY_PITCHES, solfege } from "../core/song";
import {
  capRejectReason, keyPositions, offBoardCodes, shortKeys, slotKeys, type KeyboardKind, type Stagger,
} from "../live/keyboards";
import { ACTIONS, slotOf, type Keymap } from "../live/keymap";
import { KEY_SETS, MY_CHORD_BASE, type PlayKind } from "../live/playKind";
import { blackStyle } from "./blackKey";
import type { Drag, DragSource } from "./useKeymapDrag";

/** 番号の意味。弾き方ごとに違う。 */
export interface KeyInfo {
  /** 機能の番号の始まり。 */
  actionBase: number;
  name(slot: number): string;
  /** キーの上に出すもの。 */
  label(slot: number): ReactNode;
  /** 色分け。 */
  tone(slot: number): Record<`data-${string}`, string | boolean | undefined>;
}

export interface KeymapViewProps {
  info: KeyInfo;
  keymap: Keymap;
  kind: KeyboardKind;
  stagger: Stagger;
  name(code: string): string;
  /** 選んでいる音や機能の番号と、絵で目立たせるキー。 */
  selectedSlot: number | null;
  selectedCodes: ReadonlySet<string>;
  /** 今パソコンで押しているキー。 */
  lit: ReadonlySet<string>;
  drag: Drag | null;
  start(source: DragSource): (event: ReactPointerEvent<HTMLElement>) => void;
  pickSlot(slot: number): void;
  pickKey(code: string): void;
  pickExtra(code: string): void;
}

/** 幅が足りないときに横にスクロールする枠。はみ出している間は、指でスクロールできるようにする。 */
function ScrollFrame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const element = frame.current!;
    const measure = () => setOverflow(element.scrollWidth > element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(element.firstElementChild!);
    return () => observer.disconnect();
  }, []);
  return <div ref={frame} className="keymap-scroll" data-overflow={overflow}>{children}</div>;
}

/** 置くものの一覧。単音は鍵盤、コードとドラムは札。下に機能の札を出す。 */
export function KeymapNotes({
  info, playKind, keymap, kind, name, selectedSlot, start, pickSlot, children,
}: KeymapViewProps & { playKind: PlayKind; children?: ReactNode }) {
  const keysOf = (slot: number) => slotKeys(keymap, slot, kind).map(name);
  /** 置けるものに共通の、表示と操作。 */
  const slotProps = (slot: number) => {
    const keys = keysOf(slot);
    const full = keys.join("・");
    return {
      "data-empty": keys.length === 0,
      "aria-pressed": selectedSlot === slot,
      "aria-label": `${info.name(slot)}、${full ? `キー ${full}` : "キーなし"}`,
      title: `${info.name(slot)}　${full || "キーなし"}`,
      onPointerDown: start({ slot }),
      onClick: () => pickSlot(slot),
    };
  };
  const card = (slot: number) => (
    <button key={slot} type="button" {...slotProps(slot)}>
      <span>{info.name(slot)}</span>
      <kbd>{shortKeys(keysOf(slot)) || "なし"}</kbd>
    </button>
  );
  const { sounds, actions } = KEY_SETS[playKind];
  return (
    <>
      <ScrollFrame>
        {playKind === "note" && (
          <div className="keymap-piano" role="group" aria-label="音">
            {KEY_PITCHES.map((pitch, slot) => {
              const black = isBlackKey(pitch);
              return (
                <button
                  key={pitch}
                  type="button"
                  className={black ? "black" : "white"}
                  style={black ? blackStyle(pitch, KEY_PITCHES) : undefined}
                  {...slotProps(slot)}
                >
                  <kbd>{shortKeys(keysOf(slot))}</kbd>
                  <span>{black ? "" : solfege(pitch)}<small>{pitch}</small></span>
                </button>
              );
            })}
          </div>
        )}
        {playKind === "chord" && (
          <div className="keymap-chords">
            <div className="keymap-cards" role="group" aria-label="自分のコード">
              {sounds.filter((slot) => slot >= MY_CHORD_BASE).map(card)}
            </div>
            <div className="keymap-cards" role="group" aria-label="キーに合うコード">
              {sounds.filter((slot) => slot < MY_CHORD_BASE).map(card)}
            </div>
          </div>
        )}
        {playKind === "drum" && (
          <div className="keymap-cards" role="group" aria-label="ドラム">
            {sounds.map(card)}
          </div>
        )}
      </ScrollFrame>
      {actions.length > 0 && (
        <div className="keymap-action-row">
          <div className="keymap-actions" role="group" aria-label="高さを変える機能">
            {actions.map((slot, index) => (
              <button key={slot} type="button" {...slotProps(slot)}>
                {ACTIONS[index]!.name}
                <kbd>{shortKeys(keysOf(slot)) || "なし"}</kbd>
              </button>
            ))}
          </div>
          {children}
        </div>
      )}
    </>
  );
}

const MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const MAC_LABELS: Record<string, string> = { Win: "⌘", Alt: "⌥" };

/** キーボードの絵と、絵にないキー。 */
export function KeymapKeys(props: KeymapViewProps) {
  const { info, keymap, kind, stagger, name, selectedCodes, lit, drag, start, pickKey, pickExtra } = props;
  const caps = keyPositions(kind, stagger);
  const width = Math.max(...caps.map((cap) => cap.x + cap.width));
  const height = Math.max(...caps.map((cap) => cap.y + (cap.height ?? 1)));
  /** 1段の高さ（keymap.css の --unit）を使った長さ。 */
  const units = (value: number) => `calc(var(--unit) * ${value})`;
  const extras = offBoardCodes(keymap, kind);
  const over = drag?.target.type === "key" ? drag.target.code : null;
  return (
    <ScrollFrame>
      <div className="keymap-board" data-board="" data-dragging={drag !== null}>
        <div className="keymap-keys" data-stagger={stagger} style={{ height: units(height) }}>
          {caps.map((cap) => {
            const blocked = capRejectReason(cap.code, kind) !== null;
            const slot = blocked ? null : slotOf(cap.code, keymap);
            const legend = blocked || /^(Backspace|Shift)/.test(cap.code) ? ((MAC && MAC_LABELS[cap.label]) || cap.label) : name(cap.code);
            return (
              <button
                key={cap.code}
                type="button"
                style={{
                  left: `${(cap.x / width) * 100}%`,
                  top: units(cap.y),
                  width: `calc(${(cap.width / width) * 100}% - 4px)`,
                  height: `calc(var(--unit) * ${cap.height ?? 1} - 4px)`,
                }}
                data-cap={cap.code}
                data-blocked={blocked}
                data-low={(cap.height ?? 1) < 1}
                data-over={over === cap.code}
                data-lit={lit.has(cap.code)}
                {...(slot === null ? {} : info.tone(slot))}
                tabIndex={blocked ? -1 : 0}
                aria-pressed={blocked ? undefined : selectedCodes.has(cap.code)}
                aria-label={`${legend}のキー${blocked ? "（置けません）" : slot === null ? "" : `、${info.name(slot)}`}`}
                onPointerDown={slot === null ? undefined : start({ code: cap.code })}
                onClick={() => pickKey(cap.code)}
              >
                <i>{legend}</i>
                {slot !== null && info.label(slot)}
              </button>
            );
          })}
        </div>
        {extras.length > 0 && (
          <div className="keymap-extras">
            <span>絵にないキー</span>
            {extras.map((code) => {
              const slot = slotOf(code, keymap)!;
              return (
                <button
                  key={code}
                  type="button"
                  data-lit={lit.has(code)}
                  {...info.tone(slot)}
                  aria-pressed={selectedCodes.has(code)}
                  aria-label={`${name(code)}のキー、${info.name(slot)}`}
                  onPointerDown={start({ code })}
                  onClick={() => pickExtra(code)}
                >
                  <i>{name(code)}</i>
                  {info.label(slot)}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </ScrollFrame>
  );
}
