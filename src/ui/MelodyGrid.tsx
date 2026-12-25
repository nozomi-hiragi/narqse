import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import {
  BASS_SOUNDS, MELODY_SOUNDS, MELODY_SOUND_NAMES, NOTE_PARTS, NOTE_PART_NAMES, isBlackKey, notesOverlap, pitchName, solfege,
  songSteps, type Note, type NotePart, type Pitch, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import type { PitchListener } from "../hum/listener";
import { countOutside, fitRange, MAX_LOW, MIN_LOW, rangePitches, revealAdded } from "../live/melodyRange";
import { midiToPitch } from "../live/pitch";
import type { Act } from "./App";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";
import { editorStore, useCompact } from "./layoutState";
import { octaveStore, PickOverlay, usePickFollow } from "./PickOverlay";
import { useStore } from "./store";
import { runUiAction } from "./uiActions";
import { useMajorOnly } from "./useMajorOnly";

/** 指で長く押したと見なすまでの時間。 */
const LONG_PRESS_MS = 350;
/** これより指が動いたら、スクロールと見なす。 */
const SLOP_PX = 10;
interface Drag {
  pointerId: number;
  /** 入れる高さ。音程モードでまだ何も拾っていなければnull。 */
  pitch: Pitch | null;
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
 * other はもう一方の列の音符で、薄く見せるだけ。
 * previewStart は、この行に仮表示がなければ-1。
 */
const MelodyRow = memo(function MelodyRow({
  pitch, row, steps, notes, other, previewStart, previewLength, cursorCol, onCursor, handlers, lit,
}: {
  pitch: Pitch;
  row: number;
  steps: number;
  notes: string;
  other: string;
  previewStart: number;
  previewLength: number;
  cursorCol: number;
  onCursor(row: number, col: number): void;
  handlers: RowHandlers;
  /** 音程モードで拾っている行は live、声が途切れた最後の行は last。 */
  lit?: "live" | "last";
}) {
  const parse = (joined: string): Note[] =>
    joined
      ? joined.split(",").map((text) => {
          const [start, length] = text.split(":").map(Number) as [number, number];
          return { pitch, start, length };
        })
      : [];
  const list = parse(notes);
  const noteAt = (step: number) => list.find((n) => n.start <= step && step < n.start + n.length);
  const preview: Note | null = previewStart < 0 ? null : { pitch, start: previewStart, length: previewLength };
  const bar = (note: Note) => ({
    left: `${(note.start / steps) * 100}%`,
    width: `${(note.length / steps) * 100}%`,
  });

  return (
    <div className={isBlackKey(pitch) ? "row black" : pitch.startsWith("C") ? "row octave" : "row"} data-lit={lit}>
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
        {parse(other).map((note) => (
          <div key={`other:${note.start}`} className="note ghost" style={bar(note)} aria-hidden="true" />
        ))}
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

/** 縦にスクロールが要るとき、音符のある高さ（なければ真ん中の1オクターブ）を真ん中に出す。 */
function reveal(scroller: HTMLElement, rows: readonly Pitch[], notes: readonly Note[], low: number): void {
  const body = scroller.querySelector<HTMLElement>(".body");
  if (!body || scroller.scrollHeight <= scroller.clientHeight) return;
  const found = notes.map((note) => rows.indexOf(note.pitch)).filter((index) => index >= 0);
  // 範囲の中の2つめと3つめのド（C3〜C6ならC4とC5）。ドの行は「ドレミだけ表示」でも出ている
  const middle = rangePitches(low).filter((pitch) => pitch.startsWith("C") && !isBlackKey(pitch)).slice(1, 3);
  const at = found.length > 0 ? found : middle.map((pitch) => rows.indexOf(pitch));
  const center = ((Math.min(...at) + Math.max(...at) + 1) / 2) * (body.offsetHeight / rows.length);
  // body.offsetTop は、上に残る目盛りの高さ
  scroller.scrollTop = center - (scroller.clientHeight - body.offsetTop) / 2;
}

/** その高さの音符を、行に渡す文字列にする。 */
function rowNotes(notes: readonly Note[], pitch: Pitch): string {
  return notes
    .filter((note) => note.pitch === pitch)
    .map((note) => `${note.start}:${note.length}`)
    .join(",");
}

/** メロディとベースの打ち込み画面。part の列を打ち込み、もう一方は薄く出す。 */
export function MelodyGrid({ song, part, engine, playing, act, songKey, listener }: {
  song: Song;
  part: NotePart;
  engine: Engine;
  playing: boolean;
  act: Act;
  /** 曲やパターンが替わると変わる値。 */
  songKey: string;
  listener: PitchListener;
}) {
  const steps = songSteps(song);
  const compact = useCompact();
  const name = NOTE_PART_NAMES[part];
  const notes = song[part];
  const others = song[part === "bass" ? "melody" : "bass"];
  // 行の操作は最初の1回だけ作るので、今の列はrefで読む
  const partRef = useRef(part);
  partRef.current = part;
  const scrollRef = useSyncedScroll();
  const [majorOnly, setMajorOnly] = useMajorOnly();
  // 出す3オクターブ。曲、パターン、列が替わったら音符に合わせ、範囲の外に音符が足されたら見える所まで動かす
  const viewKey = `${songKey}:${part}`;
  const [view, setView] = useState(() => ({ key: viewKey, notes, low: fitRange(notes) }));
  // 続けて届くポインターのイベントで古い値を読まないよう、refを正とする
  const dragRef = useRef<Drag | null>(null);
  if (view.key !== viewKey) setView({ key: viewKey, notes, low: fitRange(notes) });
  else if (view.notes !== notes) {
    setView({ key: viewKey, notes, low: dragRef.current ? view.low : revealAdded(view.low, view.notes, notes) });
  }
  const { low } = view;
  // 音程モード。光っている行と、タップで入る高さは同じ値を使う
  const heard = useSyncExternalStore(listener.subscribe, listener.getState);
  const octave = useStore(octaveStore);
  const picking = heard.phase !== "off";
  const lit = heard.note === null ? null : midiToPitch(heard.note + 12 * octave);
  const pickRef = useRef({ picking, lit });
  pickRef.current = { picking, lit };
  const [missed, setMissed] = useState(0);
  const endMissed = useCallback(() => setMissed(0), []);
  const shownLit = usePickFollow(scrollRef, lit, low, Number(majorOnly), (move) =>
    setView((current) => (move(current.low) === current.low ? current : { ...current, low: move(current.low) })),
  );
  // 黒鍵の行でも、音符があるものや光っているものは隠さない
  // 画面では高い音を上に置く
  const all = [...rangePitches(low)].reverse();
  const rows = majorOnly
    ? all.filter((pitch) => !isBlackKey(pitch) || pitch === shownLit || [...notes, ...others].some((note) => note.pitch === pitch))
    : all;
  const { cursorCol, onCursor, gridProps } = useRovingGrid(rows.length, steps);
  const [drag, setDragState] = useState<Drag | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setDrag = useCallback((next: Drag | null) => {
    if (!next) clearTimeout(longPress.current);
    dragRef.current = next;
    setDragState(next);
  }, []);

  // 別の列に仮表示を持ち越さない
  useLayoutEffect(() => setDrag(null), [part, setDrag]);

  // 利用者が動かしたあとは戻さないので、曲やパターン、列、音域が替わったときだけ合わせる
  useLayoutEffect(() => {
    if (scrollRef.current) reveal(scrollRef.current, rows, notes, low);
  }, [songKey, part, low]);

  // フォーカスのあるマスの行が音域の外へ出たら、Tabで止まるマスへ移す（移さないと、次のSpaceが再生になる）
  const focused = useRef<Element | null>(null);
  const shownLow = useRef(low);
  if (shownLow.current !== low) {
    shownLow.current = low;
    const active = document.activeElement;
    focused.current = active && scrollRef.current?.querySelector(".body")?.contains(active) ? active : null;
  }
  useLayoutEffect(() => {
    if (focused.current && !focused.current.isConnected) {
      scrollRef.current?.querySelector<HTMLElement>('.body [tabindex="0"]')?.focus();
    }
    focused.current = null;
  }, [low]);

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
      const target = partRef.current;
      // 音程モードでは、試聴の音もマイクが拾うので鳴らさない
      if (await act("add_note", { ...note, part: target }) && listener.getState().phase === "off") {
        engine.previewNote(note.pitch, target);
      }
    },
    [act, engine, listener],
  );

  // 行を描き直さないように、中の関数は最初の1回だけ作る（act と engine は変わらない）
  const [handlers] = useState<RowHandlers>(() => {
    const remove = (pitch: Pitch, step: number) => void act("remove_note", { pitch, step, part: partRef.current });
    return {
      add: (note) => void add(note),
      remove,
      down(pitch, step, removing, event) {
        if (event.button !== 0 || dragRef.current) return;
        const { pointerId, clientX: x, clientY: y } = event;
        const touch = event.pointerType !== "mouse";
        // 指の場合は、ブラウザが自動でつかむ。つかみ直すと lostpointercapture が届いて取り消される
        if (!touch) event.currentTarget.setPointerCapture(pointerId);
        // 音程モードで空いたマスを押したら、押した行ではなく、この瞬間に光っている高さ
        const { picking, lit } = pickRef.current;
        setDrag({ pointerId, pitch: picking && !removing ? lit : pitch, start: step, end: step, removing, waiting: touch, x, y });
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
        if (current.pitch === null) setMissed((count) => count + 1);
        else if (current.removing) remove(current.pitch, current.start);
        else void add({ pitch: current.pitch, start: current.start, length: current.end - current.start + 1 });
      },
      // スクロールに切り替わったときなどは、何も置かずに仮表示を消す
      cancel(event) {
        if (dragRef.current?.pointerId === event.pointerId) setDrag(null);
      },
    };
  });

  const outside = countOutside(notes, low);
  const range = rangePitches(low);
  const rangeButton = (direction: -1 | 1) => {
    const count = direction < 0 ? outside.below : outside.above;
    const label = `${direction < 0 ? "低い" : "高い"}音域へ`;
    return (
      <button
        type="button"
        title={label}
        aria-label={count > 0 ? `${label}（この${direction < 0 ? "下" : "上"}に音符が${count}個）` : label}
        data-outside={count > 0}
        disabled={direction < 0 ? low <= MIN_LOW : low >= MAX_LOW}
        onClick={(event) => {
          if (event.detail !== 0) event.currentTarget.blur();
          setDrag(null);
          setView({ ...view, low: low + direction });
        }}
      >
        {direction < 0 ? "▼" : "▲"}{count > 0 && ` ${count}`}
      </button>
    );
  };

  const sounds = part === "bass" ? BASS_SOUNDS : MELODY_SOUNDS;
  const chooseSound = async (sound: string) => {
    // 再生中の試聴は、engine側で鳴らさない
    if (await act(part === "bass" ? "set_bass_sound" : "set_melody_sound", { sound })) {
      engine.previewNote(part === "bass" ? "C4" : "C5", part);
    }
  };

  return (
    <section className={part === "bass" ? "panel melody bass" : "panel melody"} aria-labelledby="melody-title">
      <div className="panel-head">
        <h2 id="melody-title" className={compact ? undefined : "sr-only"}>{name}</h2>
        {/* せまい画面はタブで切り替えるので、出さない */}
        {!compact && (
          <div className="part-switch" role="group" aria-label="打ち込む列">
            {NOTE_PARTS.map((id) => (
              <button
                key={id}
                type="button"
                className={id}
                aria-pressed={part === id}
                onClick={(event) => {
                  if (event.detail !== 0) event.currentTarget.blur();
                  editorStore.set(id);
                }}
              >
                {NOTE_PART_NAMES[id]}
              </button>
            ))}
          </div>
        )}
        <div className="range-switch" role="group" aria-label="音域">
          <span className="range-name">音域</span>
          {rangeButton(-1)}
          <span className="range-text">{range[0]}〜{range.at(-1)}</span>
          {rangeButton(1)}
        </div>
        <button
          type="button"
          className="pick-toggle"
          aria-pressed={picking}
          aria-label="音程モード"
          data-hint="声や楽器の高さの行が光ります。空いたマスを押すと、光っている高さで入ります。"
          onClick={(event) => {
            if (event.detail !== 0) event.currentTarget.blur();
            // 待たずに呼ぶ（iPhoneは、操作の中でしかマイクと音を扱えない）
            if (picking) listener.stop();
            else void listener.start();
          }}
        >
          音程<span className="wide">モード</span>
        </button>
        <label className="control">
          <span>音色</span>
          <select value={part === "bass" ? song.bassSound : song.melodySound} onChange={(event) => void chooseSound(event.target.value)}>
            {sounds.map((sound) => (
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
        <VolumeSlider label={`${name}の音量`} target={part} value={song.volumes[part]} act={act} />
        <button
          type="button"
          className="hum-enter"
          aria-haspopup="dialog"
          data-hint={`マイクに歌うと、${name}の音符になります。`}
          onClick={(event) => {
            if (event.detail !== 0) event.currentTarget.blur();
            runUiAction("hum");
          }}
        >
          鼻歌で入力
        </button>
        <span className="hint" title="押すと音符を置き、右へ伸ばすと長くなります。音符を押すと消えます。">
          <span className="for-mouse">押すと音符、右へドラッグで長く。</span>
          <span className="for-touch">押すと音符、長押ししてから右へ動かすと長く。</span>
          音符を押すと消えます。
        </span>
      </div>
      <PickOverlay listener={listener} state={heard} lit={lit} missed={missed} onMissedEnd={endMissed} />
      <div className="scroll" ref={scrollRef}>
        <div className="sheet" style={sheetStyle(steps)}>
          <Ruler steps={steps} />
          <div
            className="body"
            role="group"
            aria-label={`${name}のマス目`}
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
                  notes={rowNotes(notes, pitch)}
                  other={rowNotes(others, pitch)}
                  previewStart={preview ? preview.start : -1}
                  previewLength={preview ? preview.end - preview.start + 1 : 0}
                  cursorCol={cursorCol(row)}
                  onCursor={onCursor}
                  handlers={handlers}
                  lit={picking && pitch === lit ? (heard.live ? "live" : "last") : undefined}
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
