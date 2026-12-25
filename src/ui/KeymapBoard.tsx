import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { isBlackKey, KEY_PITCHES, pitchName, solfege } from "../core/song";
import {
  capRejectReason, keyPositions, offBoardCodes, shortKeys, slotKeys, type KeyboardKind, type Stagger,
} from "../live/keyboards";
import { ACTIONS, NOTE_SLOTS, SLOT_NAMES, slotOf, type Keymap } from "../live/keymap";
import { blackStyle } from "./blackKey";
import type { Drag, DragSource } from "./useKeymapDrag";

export interface KeymapViewProps {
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

/** 音の鍵盤と、機能の札。 */
export function KeymapNotes({
  keymap, kind, name, selectedSlot, start, pickSlot, children,
}: KeymapViewProps & { children?: ReactNode }) {
  const keysOf = (slot: number) => slotKeys(keymap, slot, kind).map(name);
  return (
    <>
      <ScrollFrame>
        <div className="keymap-piano" role="group" aria-label="音">
          {KEY_PITCHES.map((pitch, slot) => {
            const keys = keysOf(slot);
            const full = keys.join("・");
            const black = isBlackKey(pitch);
            return (
              <button
                key={pitch}
                type="button"
                className={black ? "black" : "white"}
                style={black ? blackStyle(pitch, KEY_PITCHES) : undefined}
                data-empty={keys.length === 0}
                aria-pressed={selectedSlot === slot}
                aria-label={`${pitchName(pitch)}、${full ? `キー ${full}` : "キーなし"}`}
                title={`${pitchName(pitch)}　${full || "キーなし"}`}
                onPointerDown={start({ slot })}
                onClick={() => pickSlot(slot)}
              >
                <kbd>{shortKeys(keys)}</kbd>
                <span>{black ? "" : solfege(pitch)}<small>{pitch}</small></span>
              </button>
            );
          })}
        </div>
      </ScrollFrame>
      <div className="keymap-action-row">
        <div className="keymap-actions" role="group" aria-label="高さを変える機能">
          {ACTIONS.map((action, index) => {
            const slot = NOTE_SLOTS + index;
            const keys = keysOf(slot);
            const full = keys.join("・");
            return (
              <button
                key={action.name}
                type="button"
                data-empty={keys.length === 0}
                aria-pressed={selectedSlot === slot}
                aria-label={`${action.name}、${full ? `キー ${full}` : "キーなし"}`}
                title={`${action.name}　${full || "キーなし"}`}
                onPointerDown={start({ slot })}
                onClick={() => pickSlot(slot)}
              >
                {action.name}
                <kbd>{shortKeys(keys) || "なし"}</kbd>
              </button>
            );
          })}
        </div>
        {children}
      </div>
    </>
  );
}

/** キーに置いてあるものの表示。 */
function Placed({ slot }: { slot: number }) {
  const pitch = KEY_PITCHES[slot];
  if (!pitch) return <b>{ACTIONS[slot - NOTE_SLOTS]!.short}</b>;
  return <b>{solfege(pitch)}<small>{pitch}</small></b>;
}

/** 置いてあるものによる色分け。 */
function tone(slot: number | null) {
  if (slot === null) return {};
  const pitch = KEY_PITCHES[slot];
  return pitch ? { "data-octave": pitch.at(-1), "data-black": isBlackKey(pitch) } : { "data-action": true };
}

const MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const MAC_LABELS: Record<string, string> = { Win: "⌘", Alt: "⌥" };

/** キーボードの絵と、絵にないキー。 */
export function KeymapKeys(props: KeymapViewProps) {
  const { keymap, kind, stagger, name, selectedCodes, lit, drag, start, pickKey, pickExtra } = props;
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
                {...tone(slot)}
                tabIndex={blocked ? -1 : 0}
                aria-pressed={blocked ? undefined : selectedCodes.has(cap.code)}
                aria-label={`${legend}のキー${blocked ? "（置けません）" : slot === null ? "" : `、${SLOT_NAMES[slot]}`}`}
                onPointerDown={slot === null ? undefined : start({ code: cap.code })}
                onClick={() => pickKey(cap.code)}
              >
                <i>{legend}</i>
                {slot !== null && <Placed slot={slot} />}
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
                  {...tone(slot)}
                  aria-pressed={selectedCodes.has(code)}
                  aria-label={`${name(code)}のキー、${SLOT_NAMES[slot]}`}
                  onPointerDown={start({ code })}
                  onClick={() => pickExtra(code)}
                >
                  <i>{name(code)}</i>
                  <Placed slot={slot} />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </ScrollFrame>
  );
}
