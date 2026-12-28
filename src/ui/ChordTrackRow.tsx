import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { layNote, moveNote, notesOf, roomFor, sequence, type ChordNote } from "../core/chordTracks";
import { hitsOf, namedChords, nextIndex, trackRows, type NamedChord } from "../core/chordLane";
import { CHORD_LINK_LENGTH, CHORD_LINK_NAMES, CHORD_LINKS, songSteps, type ChordLink, type ChordTrack, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { playSequence } from "../live/sequence";
import type { Act } from "./App";
import { ChordBeatSelect } from "./ChordBeatSelect";
import { createEdgeScroll } from "./edgeScroll";
import { cellClass, columns, rovingCell, stepName, useRovingGrid } from "./grid";
import { ProgressionSelect } from "./ProgressionSelect";

/** 指で長く押したと見なすまでの時間と、スクロールと見なす動き。 */
const LONG_PRESS_MS = 350;
const SLOP_PX = 10;
/** マウスでこれより動いたら、つかんで動かしたと見なす。 */
const MOVE_PX = 4;
const LISTEN_SECONDS = 0.6;

const LINK_MARKS = { walk: "歩", early: "先", twofive: "Ⅴ" } as const;

/** マスの段はマウスの既定の動きを止めるので、そのままだと中の選択欄が開かない。 */
const letSelectOpen = (event: MouseEvent) => event.stopPropagation();

interface Held {
  pointerId: number;
  /** link は、つなぎの範囲の左の端をつまんでいる。 */
  kind: "add" | "move" | "size" | "link";
  /** 元のノート。足すときは、押したマス。 */
  note: ChordNote;
  /** ノートの頭から、つかんだ所までのステップ数。 */
  grab: number;
  x: number;
  y: number;
  waiting: boolean;
  moved: boolean;
}
type Shown = ChordNote & { id: number };

/** 全部の音を伸ばすだけか。 */
const isHeld = (chord: NamedChord, track: ChordTrack) => {
  const { beat, style = "hold" } = chord.style || chord.beat ? chord : track;
  return !chord.hits && !beat && style === "hold";
};

/** コードの中で鳴らす音を、札の下に小さく出す。 */
function Hits({ chord, track }: { chord: NamedChord; track: ChordTrack }) {
  const rows = trackRows([chord]);
  return hitsOf(chord, track)
    .filter((hit) => hit.start < chord.length)
    .map((hit) => {
      const row = rows.findIndex(({ tone, octave }) => tone === hit.tone % chord.pitches.length && octave === hit.octave);
      return (
        <i
          key={`${hit.tone}:${hit.octave}:${hit.start}`}
          className="chord-hit"
          aria-hidden="true"
          style={{
            left: `${(hit.start / chord.length) * 100}%`,
            width: `calc(${(Math.min(hit.length, chord.length - hit.start) / chord.length) * 100}% - 2px)`,
            top: `${55 + (Math.max(0, row) / rows.length) * 40}%`,
          }}
        />
      );
    });
}

/** 進行を1つ持つトラック。置いたノートに、前から順にコードが付く。 */
export function ChordTrackRow({ song, track, removable, engine, act, scrollRef, opened, setOpened }: {
  song: Song;
  track: ChordTrack;
  removable: boolean;
  engine: Engine;
  act: Act;
  scrollRef: RefObject<HTMLElement | null>;
  /** 中を開いているコードの頭。 */
  opened: number | null;
  setOpened: (start: number | null) => void;
}) {
  const steps = songSteps(song);
  const cellsRef = useRef<HTMLDivElement>(null);
  const { cursorCol, onCursor, gridProps } = useRovingGrid(1, steps);
  const notes: Shown[] = notesOf(song, track.id).map((note) => ({ ...note, id: note.start }));
  /** 動かしている間の、離したときの形。 */
  const [preview, setPreview] = useState<Shown[] | null>(null);
  const stopSound = useRef<(() => void) | null>(null);
  useEffect(() => () => stopSound.current?.(), []);

  const named = (shown: readonly Shown[]) => {
    const blocks = sequence(track, shown);
    const names = namedChords({ keys: song.keys, chords: blocks });
    return names.map((chord, i) => ({ ...chord, id: blocks[i]!.id }));
  };
  const listen = (shown: readonly Shown[], start: number) => {
    const chord = named(shown).find((each) => each.start === start);
    if (!chord || engine.isPlaying()) return;
    stopSound.current?.();
    stopSound.current = playSequence([{ pitches: chord.pitches, start: 0, length: LISTEN_SECONDS }], (pitch) => engine.noteOn(pitch, "chords"), () => {});
  };
  const add = async (note: ChordNote) => {
    if (await act("add_chord_note", { track: track.id, ...note })) listen(layNote(notes, { ...note, id: -1 }), note.start);
  };
  const remove = (start: number) => act("remove_chord_note", { track: track.id, start });
  const change = (start: number, next: ChordNote) => {
    // 動かしたコードを開いたままにする
    if (opened === start) setOpened(next.start);
    return act("move_chord_note", { track: track.id, start, toStart: next.start, length: next.length });
  };

  const setLink = (start: number, link?: ChordLink) => act("set_chord_link", { track: track.id, start, ...(link && { link }) });
  const toggle = (start: number) => setOpened(opened === start ? null : start);
  const latest = useRef({ steps, notes, add, toggle, change, setLink });
  latest.current = { steps, notes, add, toggle, change, setLink };
  const dragRef = useRef<ReturnType<typeof create>>(undefined);
  function create() {
    let held: Held | null = null;
    let next: ChordNote | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let x = 0;
    const stepAt = (at: number) => {
      const box = cellsRef.current!.getBoundingClientRect();
      return Math.floor(((at - box.left) / box.width) * latest.current.steps);
    };
    const aim = () => {
      if (!held?.moved) return;
      const { steps, notes } = latest.current;
      const { kind, note, grab } = held;
      const at = stepAt(x);
      const wanted: ChordNote =
        kind === "link"
          ? { ...note, link: { ...note.link!, length: Math.min(note.length, Math.max(1, note.start + note.length - at)) } }
          : kind === "move"
          ? { start: Math.min(steps - note.length, Math.max(0, at - grab)), length: note.length }
          : { start: note.start, length: Math.min(steps, Math.max(note.start + 1, at + 1)) - note.start };
      if (next?.start === wanted.start && next.length === wanted.length && next.link?.length === wanted.link?.length) return;
      next = wanted;
      setPreview(kind === "link" ? notes.map((each) => (each.start === note.start ? { ...each, link: wanted.link } : each)) : kind === "add" ? layNote(notes, { ...wanted, id: -1 }) : moveNote(notes, note.start, wanted));
    };
    const edge = createEdgeScroll(aim);
    const stop = () => {
      clearTimeout(timer);
      edge.stop();
      held = null;
      next = null;
    };
    const grabNow = () => {
      if (!held) return;
      held.waiting = false;
      held.moved = true;
      aim();
    };
    return {
      holding: () => held !== null && !held.waiting,
      cancel() {
        stop();
        setPreview(null);
      },
      down(event: PointerEvent<HTMLElement>) {
        if (held || event.button !== 0) return;
        const { pointerId, clientX, clientY } = event;
        const touch = event.pointerType !== "mouse";
        const target = event.target as HTMLElement;
        const chip = target.closest<HTMLElement>(".chord-chip");
        const at = Math.min(latest.current.steps - 1, Math.max(0, stepAt(clientX)));
        const note = chip && latest.current.notes.find(({ start }) => start === Number(chip.dataset.start));
        if (!chip && !target.closest(".cell")) return;
        held = {
          pointerId,
          kind: !note ? "add" : target.closest(".chord-link-grip") ? "link" : target.closest(".chord-grip") ? "size" : "move",
          note: note ? { start: note.start, length: note.length, ...(note.link && { link: note.link }) } : { start: at, length: 1 },
          grab: note ? at - note.start : 0,
          x: clientX, y: clientY, waiting: touch, moved: false,
        };
        x = clientX;
        if (touch) timer = setTimeout(grabNow, LONG_PRESS_MS);
      },
      move(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        const far = Math.hypot(event.clientX - held.x, event.clientY - held.y);
        if (held.waiting) {
          if (far > SLOP_PX) stop();
          return;
        }
        if (!held.moved && far <= MOVE_PX) return;
        held.moved = true;
        x = event.clientX;
        edge.at(scrollRef.current, event.clientX, event.clientY);
        aim();
      },
      up(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        const { kind, note, moved } = held;
        const wanted = next;
        stop();
        const { notes, steps, add, toggle, change, setLink } = latest.current;
        const done =
          !moved || !wanted
            ? kind === "add" ? add({ start: note.start, length: roomFor(notes, note.start, steps) }) : kind === "move" ? toggle(note.start) : null
            : kind === "link" ? (wanted.link!.length === note.link!.length ? null : setLink(note.start, wanted.link)) : kind === "add" ? add(wanted) : wanted.start === note.start && wanted.length === note.length ? null : change(note.start, wanted);
        void Promise.resolve(done).finally(() => setPreview(null));
      },
      lost(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        stop();
        setPreview(null);
      },
    };
  }
  dragRef.current ??= create();
  const drag = dragRef.current;

  useEffect(() => {
    const cells = cellsRef.current;
    const onTouchMove = (event: TouchEvent) => {
      if (drag.holding()) event.preventDefault();
    };
    window.addEventListener("pointermove", drag.move);
    window.addEventListener("pointerup", drag.up);
    window.addEventListener("pointercancel", drag.lost);
    cells?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      drag.cancel();
      window.removeEventListener("pointermove", drag.move);
      window.removeEventListener("pointerup", drag.up);
      window.removeEventListener("pointercancel", drag.lost);
      cells?.removeEventListener("touchmove", onTouchMove);
    };
  }, [drag]);

  const onChipKey = (note: ChordNote) => (event: KeyboardEvent) => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      void remove(note.start);
      return;
    }
    if (!event.shiftKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const length = note.length + (event.key === "ArrowRight" ? 1 : -1);
    if (length >= 1 && note.start + length <= steps) void change(note.start, { start: note.start, length });
  };

  const name = track.name || (track.progression.length > 0 ? "いまの進行" : "進行を選ぶ");
  // つかんだ札が作り直されないように、元の順で並べる
  const chips = named(preview ?? notes).sort((a, b) => a.id - b.id);
  return (
    <div className="row">
      <div className="label">
        {/* 見えている名前の上に、透明な選択欄を重ねる */}
        <span className="chord-track-name" title={name} data-hint="押すと、このトラックの進行を選べます。">
          <span>{name}</span>
          <ProgressionSelect song={song} track={track} act={act} label={`${name}、進行を選ぶ`} empty={name} />
        </span>
        {track.progression.length > 0 && (
          <ChordBeatSelect track={track} chords={chips} opened={opened} act={act} label={`${name}の刻み`} />
        )}
        {removable && (
          <button type="button" className="chord-track-remove" aria-label={`${name}のトラックを削除`} onClick={() => void act("remove_chord_track", { track: track.id })}>×</button>
        )}
      </div>
      <div className="cells chord-cells" ref={cellsRef} style={columns(steps)} role="group" aria-label={`${name}のノート`} {...gridProps} onPointerDown={drag.down} onContextMenu={(event) => event.preventDefault()}>
        {track.progression.length === 0 ? (
          <span className="chord-empty" onMouseDown={letSelectOpen}>
            ＋ コード進行
            <ProgressionSelect song={song} track={track} act={act} label="コード進行を選ぶ" empty="選んでください" />
          </span>
        ) : (
          <>
            {Array.from({ length: steps }, (_, step) => (
              <button
                key={step}
                type="button"
                className={cellClass(step)}
                aria-label={`${stepName(step)}にノートを置く`}
                onClick={(event) => {
                  // マウスと指はポインター側で扱う
                  if (event.detail === 0) void add({ start: step, length: roomFor(notes, step, steps) });
                }}
                {...rovingCell(0, step, cursorCol(0), onCursor)}
              />
            ))}
            {chips.map((chord) => (
              <button
                key={`note:${chord.id}`}
                type="button"
                className="chord-chip"
                data-start={chord.start}
                data-length={chord.length}
                style={{ left: `${(chord.start / steps) * 100}%`, width: `${(chord.length / steps) * 100}%` }}
                title={chord.name}
                aria-label={`${stepName(chord.start)}、${chord.name}、長さ${chord.length}。押すと中の音を打ち込む`}
                data-hint="押すと下に開いて、中の音を打ち込めます。ドラッグで移動、右の端をドラッグで長さが変わります。"
                onClick={(event) => {
                  if (event.detail === 0) toggle(chord.start);
                }}
                onKeyDown={onChipKey(chord)}
                aria-expanded={opened === chord.start}
              >
                {chord.name}
                {!isHeld(chord, track) && <Hits chord={chord} track={track} />}
                {chord.link && <span className="chord-link-zone" aria-hidden="true" style={{ width: `${Math.min(1, chord.link.length / chord.length) * 100}%` }}>
                  <span className="chord-link-grip" />
                </span>}
                <span className="chord-grip" aria-hidden="true" />
              </button>
            ))}
            {/* コードの境目の印。押すと、次のコードへのつなぎ方を選べる */}
            {!preview && chips.map((chord, i) => {
              const next = chips[nextIndex(chips, i, song.bars)];
              if (!next) return null;
              const label = `${chord.name}から${next.name}へのつなぎ方`;
              const { link } = chord;
              return (
                <span
                  key={`link:${chord.id}`}
                  className="chord-link"
                  onMouseDown={letSelectOpen}
                  data-kind={link?.kind}
                  data-last={chord.start + chord.length === steps || undefined}
                  style={{ left: `${((chord.start + chord.length) / steps) * 100}%` }}
                  title={`${label}${link ? `：${CHORD_LINK_NAMES[link.kind]}。しま模様の左の端をつまむと長さが変わります` : ""}`}
                >
                  {link ? LINK_MARKS[link.kind] : "＋"}
                  <select
                    aria-label={label}
                    value={link?.kind ?? ""}
                    onChange={(event) => {
                      const kind = CHORD_LINKS.find((each) => each === event.target.value);
                      // 種類だけを替えるときは、決めた長さを残す
                      void setLink(chord.start, kind && { kind, length: link?.length ?? Math.min(CHORD_LINK_LENGTH, chord.length) });
                    }}
                  >
                    <option value="">つなぎなし</option>
                    {CHORD_LINKS.map((kind) => <option key={kind} value={kind}>{CHORD_LINK_NAMES[kind]}</option>)}
                  </select>
                </span>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
