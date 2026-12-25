import { memo, useCallback, useRef, useState, type PointerEvent } from "react";
import {
  MELODY_SOUNDS, MELODY_SOUND_NAMES, PITCHES, notesOverlap, songSteps, type Note, type Pitch, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";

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

interface RowHandlers {
  add(note: Note): void;
  remove(pitch: Pitch, step: number): void;
  down(pitch: Pitch, step: number, removing: boolean, event: PointerEvent<HTMLElement>): void;
  move(steps: number, event: PointerEvent<HTMLElement>): void;
  up(event: PointerEvent<HTMLElement>): void;
  cancel(event: PointerEvent<HTMLElement>): void;
}

function stepFromPointer(event: PointerEvent<HTMLElement>, steps: number): number {
  const rect = event.currentTarget.getBoundingClientRect();
  const step = Math.floor(((event.clientX - rect.left) / rect.width) * steps);
  return Math.min(steps - 1, Math.max(0, step));
}

/**
 * 中身が変わった行だけを描き直す。そのため、音符は "開始:長さ" を並べた文字列で受け取る。
 * previewStart は、この行に仮表示がなければ-1。
 */
const MelodyRow = memo(function MelodyRow({
  pitch, row, steps, notes, previewStart, previewLength, cursorCol, onCursor, handlers,
}: {
  pitch: Pitch;
  row: number;
  steps: number;
  notes: string;
  previewStart: number;
  previewLength: number;
  cursorCol: number;
  onCursor(row: number, col: number): void;
  handlers: RowHandlers;
}) {
  const list: Note[] = notes
    ? notes.split(",").map((text) => {
        const [start, length] = text.split(":").map(Number) as [number, number];
        return { pitch, start, length };
      })
    : [];
  const noteAt = (step: number) => list.find((n) => n.start <= step && step < n.start + n.length);
  const preview: Note | null = previewStart < 0 ? null : { pitch, start: previewStart, length: previewLength };
  const bar = (note: Note) => ({
    left: `${(note.start / steps) * 100}%`,
    width: `${(note.length / steps) * 100}%`,
  });

  return (
    <div className={pitch.startsWith("C") ? "row octave" : "row"}>
      <div className="label">
        {SOLFEGE[pitch.charAt(0)]} <small>{pitch}</small>
      </div>
      <div
        className="cells"
        style={columns(steps)}
        onPointerDown={(event) => {
          const step = stepFromPointer(event, steps);
          handlers.down(pitch, step, noteAt(step) !== undefined, event);
        }}
        onPointerMove={(event) => handlers.move(steps, event)}
        onPointerUp={handlers.up}
        onPointerCancel={handlers.cancel}
        onLostPointerCapture={handlers.cancel}
      >
        {Array.from({ length: steps }, (_, step) => {
          const note = noteAt(step);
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
                if (note) handlers.remove(pitch, step);
                else handlers.add({ pitch, start: step, length: 1 });
              }}
              onKeyDown={(event) => {
                if (!event.shiftKey || !note || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                event.preventDefault();
                const length = note.length + (event.key === "ArrowRight" ? 1 : -1);
                if (length >= 1 && note.start + length <= steps) handlers.add({ pitch, start: note.start, length });
              }}
              {...rovingCell(row, step, cursorCol, onCursor)}
            />
          );
        })}
        {list.map((note) => (
          <div
            key={note.start}
            className={preview && notesOverlap(preview, note) ? "note replaced" : "note"}
            style={bar(note)}
            aria-hidden="true"
          />
        ))}
        {preview && <div className="note preview" style={bar(preview)} aria-hidden="true" />}
      </div>
    </div>
  );
});

export function MelodyGrid({ song, engine, playing, act }: {
  song: Song;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const scrollRef = useSyncedScroll();
  const { cursorCol, onCursor, gridProps } = useRovingGrid(ROWS.length, steps);
  // 続けて届くポインターのイベントで古い値を読まないよう、refを正とする
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const setDrag = useCallback((next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  }, []);

  const add = useCallback(
    async (note: Note) => {
      if (await act("add_note", note)) engine.previewNote(note.pitch);
    },
    [act, engine],
  );

  // 行を描き直さないように、中の関数は最初の1回だけ作る（act と engine は変わらない）
  const [handlers] = useState<RowHandlers>(() => {
    const remove = (pitch: Pitch, step: number) => void act("remove_note", { pitch, step });
    return {
      add: (note) => void add(note),
      remove,
      down(pitch, step, removing, event) {
        if (event.button !== 0 || dragRef.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ pointerId: event.pointerId, pitch, start: step, end: step, removing });
      },
      move(total, event) {
        const current = dragRef.current;
        if (!current || current.pointerId !== event.pointerId || current.removing) return;
        const end = Math.max(current.start, stepFromPointer(event, total));
        if (end !== current.end) setDrag({ ...current, end });
      },
      up(event) {
        const current = dragRef.current;
        if (!current || current.pointerId !== event.pointerId) return;
        setDrag(null);
        if (current.removing) remove(current.pitch, current.start);
        else void add({ pitch: current.pitch, start: current.start, length: current.end - current.start + 1 });
      },
      // スクロールに切り替わったときなどは、何も置かずに仮表示を消す
      cancel(event) {
        if (dragRef.current?.pointerId === event.pointerId) setDrag(null);
      },
    };
  });

  const chooseSound = async (sound: string) => {
    // 再生中の試聴は、engine側で鳴らさない
    if (await act("set_melody_sound", { sound })) engine.previewNote("C5");
  };

  return (
    <section className="panel melody" aria-labelledby="melody-title">
      <div className="panel-head">
        <h2 id="melody-title">メロディ</h2>
        <label className="control">
          <span>音色</span>
          <select value={song.melodySound} onChange={(event) => void chooseSound(event.target.value)}>
            {MELODY_SOUNDS.map((sound) => (
              <option key={sound} value={sound}>{MELODY_SOUND_NAMES[sound]}</option>
            ))}
          </select>
        </label>
        <VolumeSlider label="メロディの音量" target="melody" value={song.volumes.melody} act={act} />
        <span className="hint">押すと音符、右へドラッグで長く。音符を押すと消えます。</span>
      </div>
      <div className="scroll" ref={scrollRef}>
        <div className="sheet" style={sheetStyle(steps)}>
          <Ruler steps={steps} />
          <div className="body" role="group" aria-label="メロディのマス目" {...gridProps}>
            {ROWS.map((pitch, row) => {
              const preview = drag && !drag.removing && drag.pitch === pitch ? drag : null;
              return (
                <MelodyRow
                  key={pitch}
                  pitch={pitch}
                  row={row}
                  steps={steps}
                  notes={song.melody
                    .filter((note) => note.pitch === pitch)
                    .map((note) => `${note.start}:${note.length}`)
                    .join(",")}
                  previewStart={preview ? preview.start : -1}
                  previewLength={preview ? preview.end - preview.start + 1 : 0}
                  cursorCol={cursorCol(row)}
                  onCursor={onCursor}
                  handlers={handlers}
                />
              );
            })}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </div>
      </div>
    </section>
  );
}
