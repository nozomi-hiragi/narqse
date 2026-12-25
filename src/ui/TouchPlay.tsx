import { useEffect, useRef, useState } from "react";
import { PITCHES, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { getLiveInput } from "../live/liveInput";
import { createScreenLock, preventGestures } from "../touch/guard";
import type { Act } from "./App";
import { editorStore, notePart, recordingStore } from "./layoutState";
import { useStore } from "./store";
import { TouchSettings } from "./TouchSettings";
import { TouchSurface, type Drawn } from "./TouchSurface";
import {
  colsRange, colsStore, hasKeys, layoutStore, shownCols, shownLayout, sizeStore, slideStore, turnStore, type Box, type Layout,
} from "./touchState";
import { runUiAction } from "./uiActions";
import { useThrough } from "./useThrough";
import "../touch/turn.css";
import "../touch/surface.css";
import "./touch-play.css";

interface Props {
  song: Song;
  engine: Engine;
  playing: boolean;
  act: Act;
  error: string | null;
  onDismissError(): void;
  onClose(): void;
}

/** 画面いっぱいの楽器。音は getLiveInput() を通すので、記録も鍵盤と同じように働く。 */
export function TouchPlay({ song, engine, playing, act, error, onDismissError, onClose }: Props) {
  const layout = useStore(layoutStore);
  const size = useStore(sizeStore);
  const slide = useStore(slideStore);
  const turn = useStore(turnStore);
  const part = notePart(useStore(editorStore));
  const recording = useStore(recordingStore);
  const through = useThrough(engine, song);
  const [settings, setSettings] = useState(false);
  const [box, setBox] = useState<Box>({ width: Infinity, height: Infinity });
  const [drawn, setDrawn] = useState<Drawn>({ notes: [], start: 0, atLow: true, atHigh: true });
  const [keyStart, setKeyStart] = useState<number | null>(null);
  const [gridStart, setGridStart] = useState<number>(PITCHES.indexOf("C3"));
  // 「鍵盤」を押したときは、前に使っていた鍵盤の並べ方に戻す
  const lastKeys = useRef<Layout>("keys");
  if (hasKeys(layout)) lastKeys.current = layout;
  const root = useRef<HTMLDivElement>(null);

  // 見えている音だけを、先に作っておく
  const sound = part === "bass" ? song.bassSound : song.melodySound;
  useEffect(() => {
    getLiveInput()?.warm(drawn.notes.map((note) => PITCHES[note]!));
  }, [drawn.notes.join(), part, sound, song.drumKit]);

  useEffect(() => {
    root.current?.focus();
    const allow = preventGestures();
    const lock = createScreenLock();
    void lock.keep();
    const onVisibility = () => {
      if (!document.hidden) void lock.keep();
    };
    // 電話や画面ロックのあとも、次に触れたときに鳴らせる状態へ戻す
    const unlock = () => getLiveInput()?.unlock();
    const types = ["pointerdown", "pointerup", "touchend", "click"];
    for (const type of types) document.addEventListener(type, unlock, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      allow();
      lock.release();
      for (const type of types) document.removeEventListener(type, unlock, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // 「キーボードで弾く」を終えるEscは、そちらが先に使う
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (settings) setSettings(false);
      else onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settings, onClose]);

  const shown = shownLayout(layout, box);
  const chosenCols = colsStore(box);
  const cols = shownCols(useStore(chosenCols), size, box.width);
  const colsLimit = colsRange(box.width);
  const move = (direction: 1 | -1) => {
    if (shown === "pads") setGridStart(drawn.start + 12 * direction);
    else setKeyStart(drawn.start + 7 * direction);
  };
  const range = drawn.notes.length > 0 ? `${PITCHES[drawn.notes[0]!]}〜${PITCHES[drawn.notes.at(-1)!]}` : "";

  const modes = [
    ["鍵盤", hasKeys(layout), lastKeys.current],
    ["パッド", layout === "pads", "pads"],
    ["ドラム", layout === "drums", "drums"],
  ] as const;

  return (
    <div ref={root} className="touch-screen" role="dialog" aria-modal="true" aria-label="タッチで弾く" tabIndex={-1}>
      <div className="turnable touch-turnable" data-turn={turn}>
        <div className="touch-bar">
          <div>
            <button type="button" onClick={onClose}>✕ 戻る</button>
            <span className="touch-group" role="group" aria-label="弾くもの">
              {modes.map(([name, pressed, next]) => (
                <button key={name} type="button" aria-pressed={pressed} onClick={() => layoutStore.set(next)}>{name}</button>
              ))}
            </span>
            {shown === "pads" && (
              <span className="touch-group" role="group" aria-label="パッドの列の数">
                <button type="button" aria-label="列を減らす" disabled={cols <= colsLimit.min} onClick={() => chosenCols.set(cols - 1)}>−</button>
                <span className="touch-cols">{cols}列</span>
                <button type="button" aria-label="列を増やす" disabled={cols >= colsLimit.max} onClick={() => chosenCols.set(cols + 1)}>＋</button>
              </span>
            )}
            {shown !== "drums" && (
              <span className="touch-group" role="group" aria-label="音域">
                <button type="button" aria-label="低い音へ" disabled={drawn.atLow} onClick={() => move(-1)}>◀</button>
                <span className="touch-range">{range}</span>
                <button type="button" aria-label="高い音へ" disabled={drawn.atHigh} onClick={() => move(1)}>▶</button>
              </span>
            )}
            <button type="button" onClick={() => void act(playing ? "stop" : "play")}>{playing ? "■ 停止" : "▶ 再生"}</button>
            <button type="button" className="touch-record" aria-pressed={recording} disabled={through} onClick={() => runUiAction("record-notes")}>
              ● {recording ? "記録中" : "記録"}
            </button>
            <button type="button" aria-expanded={settings} onClick={() => setSettings(!settings)}>設定</button>
          </div>
        </div>
        <TouchSurface
          engine={engine}
          layout={layout}
          size={size}
          slide={slide}
          turn={turn}
          keyStart={keyStart}
          gridStart={gridStart}
          cols={cols}
          onDrawn={setDrawn}
          onMeasure={setBox}
        />
        {settings && (
          <div className="touch-backdrop" onClick={(event) => event.target === event.currentTarget && setSettings(false)}>
            <div className="touch-settings" role="group" aria-label="タッチで弾く設定">
              <button type="button" className="touch-close" onClick={() => setSettings(false)}>閉じる</button>
              <TouchSettings song={song} act={act} box={box} />
            </div>
          </div>
        )}
        {error !== null && (
          <div className="error touch-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={onDismissError}>閉じる</button>
          </div>
        )}
      </div>
    </div>
  );
}
