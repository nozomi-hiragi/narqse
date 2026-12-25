import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { PITCHES, notesOverlap, songSteps, type Note, type Pitch, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { Playhead, Ruler, VolumeSlider, cellClass, columns, stepName, useRovingGrid } from "./grid";

/** 画面では高い音を上に置く。 */
const ROWS = [...PITCHES].reverse();
const SOLFEGE: Record<string, string> = { C: "ド", D: "レ", E: "ミ", F: "ファ", G: "ソ", A: "ラ", B: "シ" };
const pitchName = (pitch: Pitch) => `${SOLFEGE[pitch.charAt(0)]}（${pitch}）`;

interface Drag {
  pointerId: number;
  pitch: Pitch;
  start: number;
  end: number;
  /** 音符の上で押し始めたら、離したときに消す。 */
  removing: boolean;
}

export function MelodyGrid({ song, engine, playing, act }: {
  song: Song;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const { cellProps, gridProps } = useRovingGrid(ROWS.length, steps);
  // 続けて届くポインターのイベントで古い値を読まないよう、refを正とする
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };

  const noteAt = (pitch: Pitch, step: number) =>
    song.melody.find((n) => n.pitch === pitch && n.start <= step && step < n.start + n.length);

  const add = async (note: Note) => {
    if (await act("add_note", note)) engine.previewNote(note.pitch);
  };
  const remove = (pitch: Pitch, step: number) => void act("remove_note", { pitch, step });

  const stepFromPointer = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const step = Math.floor(((event.clientX - rect.left) / rect.width) * steps);
    return Math.min(steps - 1, Math.max(0, step));
  };

  const onPointerDown = (pitch: Pitch) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    const step = stepFromPointer(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ pointerId: event.pointerId, pitch, start: step, end: step, removing: noteAt(pitch, step) !== undefined });
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId || current.removing) return;
    const end = Math.max(current.start, stepFromPointer(event));
    if (end !== current.end) setDrag({ ...current, end });
  };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    setDrag(null);
    if (current.removing) remove(current.pitch, current.start);
    else void add({ pitch: current.pitch, start: current.start, length: current.end - current.start + 1 });
  };
  // スクロールに切り替わったときなどは、何も置かずに仮表示を消す
  const onPointerCancel = (event: PointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) setDrag(null);
  };

  const onCellKeyDown = (pitch: Pitch, step: number) => (event: KeyboardEvent) => {
    if (!event.shiftKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    const note = noteAt(pitch, step);
    if (!note) return;
    event.preventDefault();
    const length = note.length + (event.key === "ArrowRight" ? 1 : -1);
    if (length >= 1 && note.start + length <= steps) void add({ pitch, start: note.start, length });
  };

  const preview: Note | null =
    drag && !drag.removing ? { pitch: drag.pitch, start: drag.start, length: drag.end - drag.start + 1 } : null;
  const bar = (note: Note) => ({
    left: `${(note.start / steps) * 100}%`,
    width: `${(note.length / steps) * 100}%`,
  });

  return (
    <section className="panel melody" aria-labelledby="melody-title">
      <div className="panel-head">
        <h2 id="melody-title">メロディ</h2>
        <VolumeSlider label="メロディの音量" target="melody" value={song.volumes.melody} act={act} />
        <span className="hint">
          押すと音符、右へドラッグで長く、音符を押すと消えます（キーボードではShift+左右で長さ）。狭い画面は目盛りをなぞって横へ移動。
        </span>
      </div>
      <div className="scroll">
        <div className="sheet">
          <Ruler steps={steps} />
          <div className="body" role="group" aria-label="メロディのマス目" {...gridProps}>
            {ROWS.map((pitch, row) => (
              <div className={pitch.startsWith("C") ? "row octave" : "row"} key={pitch}>
                <div className="label">
                  {SOLFEGE[pitch.charAt(0)]} <small>{pitch}</small>
                </div>
                <div
                  className="cells"
                  style={columns(steps)}
                  onPointerDown={onPointerDown(pitch)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerCancel}
                  onLostPointerCapture={onPointerCancel}
                >
                  {Array.from({ length: steps }, (_, step) => {
                    const note = noteAt(pitch, step);
                    return (
                      <button
                        key={step}
                        type="button"
                        className={cellClass(step)}
                        aria-label={`${pitchName(pitch)} ${stepName(step)}${note ? `、長さ${note.length}の音符` : ""}`}
                        aria-pressed={note !== undefined}
                        // マウスとタッチはポインター側で扱う。detailが0なのはキーボードや読み上げからの操作
                        onClick={(event) => {
                          if (event.detail !== 0) return;
                          if (note) remove(pitch, step);
                          else void add({ pitch, start: step, length: 1 });
                        }}
                        onKeyDown={onCellKeyDown(pitch, step)}
                        {...cellProps(row, step)}
                      />
                    );
                  })}
                  {song.melody
                    .filter((note) => note.pitch === pitch)
                    .map((note) => (
                      <div
                        key={note.start}
                        className={preview && notesOverlap(preview, note) ? "note replaced" : "note"}
                        style={bar(note)}
                        aria-hidden="true"
                      />
                    ))}
                  {preview?.pitch === pitch && <div className="note preview" style={bar(preview)} aria-hidden="true" />}
                </div>
              </div>
            ))}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </div>
      </div>
    </section>
  );
}
