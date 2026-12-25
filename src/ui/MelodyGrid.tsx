import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import {
  MELODY_SOUNDS, MELODY_SOUND_NAMES, PITCHES, isBlackKey, notesOverlap, pitchName, solfege, songSteps, type Note, type Pitch, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";
import { useMajorOnly } from "./useMajorOnly";

/** 指で長く押したと見なすまでの時間。 */
const LONG_PRESS_MS = 350;
/** これより指が動いたら、スクロールと見なす。 */
const SLOP_PX = 10;
/** 画面では高い音を上に置く。 */
const ROWS = [...PITCHES].reverse();
interface Drag {
  pointerId: number;
  pitch: Pitch;
  start: number;
  end: number;
  /** 音符の上で押し始めたら、離したときに消す。 */
  removing: boolean;
  /** 指で押した直後。タップかスクロールか、まだ分からないので、伸ばさず仮表示もしない。 */
  waiting: boolean;
  x: number;
  y: number;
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
    <div className={isBlackKey(pitch) ? "row black" : pitch.startsWith("C") ? "row octave" : "row"}>
      <div className="label">
        {solfege(pitch)} <small>{pitch}</small>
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
        // 長押しでメニューが出ると、伸ばせなくなる
        onContextMenu={(event) => event.preventDefault()}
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

/** 縦にスクロールが要るとき、音符のある高さ（なければC4〜C5）を真ん中に出す。 */
function reveal(scroller: HTMLElement, rows: readonly Pitch[], notes: readonly Note[]): void {
  const body = scroller.querySelector<HTMLElement>(".body");
  if (!body || scroller.scrollHeight <= scroller.clientHeight) return;
  const found = notes.map((note) => rows.indexOf(note.pitch));
  const at = found.length > 0 ? found : [rows.indexOf("C5"), rows.indexOf("C4")];
  const center = ((Math.min(...at) + Math.max(...at) + 1) / 2) * (body.offsetHeight / rows.length);
  // body.offsetTop は、上に残る目盛りの高さ
  scroller.scrollTop = center - (scroller.clientHeight - body.offsetTop) / 2;
}

export function MelodyGrid({ song, engine, playing, act, songKey }: {
  song: Song;
  engine: Engine;
  playing: boolean;
  act: Act;
  /** 曲やパターンが替わると変わる値。 */
  songKey: string;
}) {
  const steps = songSteps(song);
  const scrollRef = useSyncedScroll();
  const [majorOnly, setMajorOnly] = useMajorOnly();
  // 黒鍵の行でも、音符があるものは隠さない
  const rows = majorOnly
    ? ROWS.filter((pitch) => !isBlackKey(pitch) || song.melody.some((note) => note.pitch === pitch))
    : ROWS;
  const { cursorCol, onCursor, gridProps } = useRovingGrid(rows.length, steps);
  // 続けて届くポインターのイベントで古い値を読まないよう、refを正とする
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setDrag = useCallback((next: Drag | null) => {
    if (!next) clearTimeout(longPress.current);
    dragRef.current = next;
    setDragState(next);
  }, []);

  // 利用者が動かしたあとは戻さないので、曲やパターンが替わったときだけ合わせる
  useLayoutEffect(() => {
    if (scrollRef.current) reveal(scrollRef.current, rows, song.melody);
  }, [songKey]);

  // 長押しで音符を伸ばしている間だけ、画面のスクロールを止める（passiveでは止められない）
  useEffect(() => {
    const element = scrollRef.current;
    const onTouchMove = (event: TouchEvent) => {
      if (dragRef.current && !dragRef.current.waiting) event.preventDefault();
    };
    element?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      element?.removeEventListener("touchmove", onTouchMove);
      clearTimeout(longPress.current);
    };
  }, [scrollRef]);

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
        const { pointerId, clientX: x, clientY: y } = event;
        const touch = event.pointerType !== "mouse";
        // 指の場合は、ブラウザが自動でつかむ。つかみ直すと lostpointercapture が届いて取り消される
        if (!touch) event.currentTarget.setPointerCapture(pointerId);
        setDrag({ pointerId, pitch, start: step, end: step, removing, waiting: touch, x, y });
        if (!touch || removing) return;
        longPress.current = setTimeout(() => {
          const current = dragRef.current;
          if (current?.pointerId === pointerId) setDrag({ ...current, waiting: false });
        }, LONG_PRESS_MS);
      },
      move(total, event) {
        const current = dragRef.current;
        if (!current || current.pointerId !== event.pointerId) return;
        if (current.waiting) {
          if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > SLOP_PX) setDrag(null);
          return;
        }
        if (current.removing) return;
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
        <label className="control">
          <input type="checkbox" checked={majorOnly} onChange={(event) => setMajorOnly(event.target.checked)}
            // マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない
            onClick={(event) => { if (event.detail !== 0) event.currentTarget.blur(); }} />
          <span className="major-only">ドレミ<span className="wide">だけ表示</span></span>
        </label>
        <VolumeSlider label="メロディの音量" target="melody" value={song.volumes.melody} act={act} />
        <span className="hint" title="押すと音符を置き、右へ伸ばすと長くなります。音符を押すと消えます。">
          <span className="for-mouse">押すと音符、右へドラッグで長く。</span>
          <span className="for-touch">押すと音符、長押ししてから右へ動かすと長く。</span>
          音符を押すと消えます。
        </span>
      </div>
      <div className="scroll" ref={scrollRef}>
        <div className="sheet" style={sheetStyle(steps)}>
          <Ruler steps={steps} />
          <div
            className="body"
            role="group"
            aria-label="メロディのマス目"
            style={{ "--rows": rows.length } as CSSProperties}
            {...gridProps}
          >
            {rows.map((pitch, row) => {
              const preview = drag && !drag.removing && !drag.waiting && drag.pitch === pitch ? drag : null;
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
