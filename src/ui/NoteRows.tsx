import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { layNote } from "../core/chordTracks";
import type { Pitch } from "../core/song";
import type { Engine } from "../core/types";
import { AGAIN_MS, clickedByKey } from "./blur";
import { createEdgeScroll } from "./edgeScroll";
import { listen, pressKey } from "./listen";
import { usePhase } from "./phase";
import { cellClass, columns, rovingCell, stepName, useRovingGrid } from "./grid";

/** 指で長く押したと見なすまでの時間と、スクロールと見なす動き。 */
const LONG_PRESS_MS = 350;
const SLOP_PX = 10;
/** マウスでこれより動いたら、つかんで動かしたと見なす。 */
const MOVE_PX = 4;

export interface NoteRow {
  key: string;
  label: string;
  /** 太字で目立たせる行。 */
  strong?: boolean;
}
/** 音1つ。start は、範囲の頭から数えたステップ。 */
export interface RowNote {
  row: number;
  start: number;
  length: number;
}
/** 打ち込める横の範囲。コード1つか、つなぎ1つ。 */
export interface NoteRegion {
  /** 範囲の見分け。 */
  id: string;
  /** この範囲が入っているコードの頭。 */
  chord: number;
  name: string;
  start: number;
  length: number;
  /** 今選んでいる範囲。 */
  here: boolean;
  notes: readonly RowNote[];
  /** その行で鳴る高さ。なければ、その行には置けない。 */
  pitchOf(row: number): Pitch | undefined;
}

/** 重なる音は、重ならない所だけを残す。 */
const lay = (notes: readonly RowNote[], added: RowNote): RowNote[] => [
  ...notes.filter(({ row }) => row !== added.row),
  ...layNote(notes.filter(({ row }) => row === added.row), added),
];
const same = (a: RowNote, b: RowNote) => a.row === b.row && a.start === b.start && a.length === b.length;

interface Held {
  pointerId: number;
  kind: "add" | "move" | "size";
  region: NoteRegion;
  note: RowNote;
  grab: number;
  x: number;
  y: number;
  waiting: boolean;
  moved: boolean;
  /** 押したときに、もう音を鳴らした。 */
  heard: boolean;
  /** 置いたばかりの音を、すぐにもう一度押した。動かさずに離しても消さない。 */
  again: boolean;
}

/** 曲の頭から終わりまで横につながった、打ち込みの行。置けるのは regions の中だけ。 */
export function NoteRows({ rows, regions, steps, engine, scrollRef, save, focus, shade }: {
  rows: readonly NoteRow[];
  regions: readonly NoteRegion[];
  steps: number;
  engine: Engine;
  scrollRef: RefObject<HTMLElement | null>;
  save: (region: NoteRegion, notes: readonly RowNote[]) => Promise<unknown>;
  focus: (chord: number) => void;
  /** しま模様を付けるステップ。 */
  shade?: (step: number) => boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const { cursorCol, onCursor, gridProps } = useRovingGrid(rows.length, steps);
  const [preview, setPreview] = useState<{ id: string; notes: RowNote[] } | null>(null);

  const hear = (region: NoteRegion, { row }: RowNote) => {
    const pitch = region.pitchOf(row);
    if (pitch) listen(engine, [pitch], "chords");
  };
  const put = async (region: NoteRegion, rest: readonly RowNote[], note: RowNote, heard = false) => {
    if (await save(region, lay(rest, note)) && !heard) hear(region, note);
  };
  /** 左の名前を押したときの音。選んでいるコードの所の高さで鳴らす。 */
  const keyPitch = (row: number) =>
    [...regions].sort((a, b) => Number(b.here) - Number(a.here)).map((region) => region.pitchOf(row)).find((pitch) => pitch !== undefined);

  const latest = useRef({ steps, regions, focus, save, put, hear });
  latest.current = { steps, regions, focus, save, put, hear };
  const dragRef = useRef<ReturnType<typeof create>>(undefined);
  function create() {
    let held: Held | null = null;
    let next: RowNote | null = null;
    /** 最後に置いた音と、その時刻。 */
    let placed: { id: string; row: number; start: number; at: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let x = 0;
    let y = 0;
    const boxes = () => [...(boxRef.current?.querySelectorAll<HTMLElement>(".cells") ?? [])].map((cells) => cells.getBoundingClientRect());
    /** 曲の頭から数えたステップ。 */
    const stepAt = () => {
      const box = boxes()[0]!;
      return Math.floor(((x - box.left) / box.width) * latest.current.steps);
    };
    const rowAt = () => {
      const all = boxes();
      const at = all.findIndex(({ bottom }) => y < bottom);
      return at < 0 ? all.length - 1 : at;
    };
    const others = ({ region, note }: Held) => region.notes.filter((each) => !same(each, note));
    const aim = () => {
      if (!held?.moved) return;
      const { kind, region, note, grab } = held;
      const at = stepAt() - region.start;
      const row = rowAt();
      const wanted: RowNote =
        kind === "move"
          ? { row: region.pitchOf(row) ? row : note.row, start: Math.min(region.length - note.length, Math.max(0, at - grab)), length: note.length }
          : { ...note, length: Math.min(region.length, Math.max(note.start + 1, at + 1)) - note.start };
      if (next && same(next, wanted)) return;
      next = wanted;
      setPreview({ id: region.id, notes: lay(kind === "add" ? region.notes : others(held), wanted) });
    };
    const edge = createEdgeScroll(aim);
    const stop = () => {
      clearTimeout(timer);
      edge.stop();
      held = null;
      next = null;
    };
    return {
      holding: () => held !== null && !held.waiting,
      cancel() {
        stop();
        setPreview(null);
      },
      down(event: PointerEvent<HTMLElement>) {
        if (held || event.button !== 0) return;
        const target = event.target as HTMLElement;
        const cells = target.closest<HTMLElement>(".cells");
        const chip = target.closest<HTMLElement>(".chord-note");
        if (!cells || (!chip && !target.closest(".cell"))) return;
        x = event.clientX;
        y = event.clientY;
        const row = Number(cells.dataset.row);
        const step = Math.min(latest.current.steps - 1, Math.max(0, stepAt()));
        const region = latest.current.regions.find((each) =>
          chip ? each.id === chip.dataset.region : each.start <= step && step < each.start + each.length,
        );
        if (!region?.pitchOf(row)) return;
        latest.current.focus(region.chord);
        const at = step - region.start;
        const found = chip && region.notes.find((note) => note.row === row && note.start === Number(chip.dataset.start));
        const touch = event.pointerType !== "mouse";
        held = {
          pointerId: event.pointerId,
          kind: !found ? "add" : target.closest(".chord-grip") ? "size" : "move",
          region,
          note: found || { row, start: at, length: 1 },
          grab: found ? at - found.start : 0,
          x, y, waiting: touch, moved: false, heard: !touch && !found,
          again: !!found && placed?.id === region.id && placed.row === row && placed.start === found.start && event.timeStamp - placed.at < AGAIN_MS,
        };
        if (held.heard) latest.current.hear(region, held.note);
        if (touch) {
          timer = setTimeout(() => {
            if (!held) return;
            held.waiting = false;
            held.moved = true;
            aim();
          }, LONG_PRESS_MS);
        }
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
        y = event.clientY;
        edge.at(scrollRef.current, x, y);
        aim();
      },
      up(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        const was = held;
        const wanted = next;
        stop();
        const { kind, region, note, moved, again } = was;
        if (kind === "add") placed = { id: region.id, row: note.row, start: note.start, at: event.timeStamp };
        const { save, put } = latest.current;
        const done =
          kind === "add" ? put(region, region.notes, wanted ?? note, was.heard)
          : !moved || !wanted ? (kind === "move" && !again ? save(region, others(was)) : null)
          : same(wanted, note) ? null : put(region, others(was), wanted);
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
    const box = boxRef.current;
    const onTouchMove = (event: TouchEvent) => {
      if (drag.holding()) event.preventDefault();
    };
    window.addEventListener("pointermove", drag.move);
    window.addEventListener("pointerup", drag.up);
    window.addEventListener("pointercancel", drag.lost);
    box?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      drag.cancel();
      window.removeEventListener("pointermove", drag.move);
      window.removeEventListener("pointerup", drag.up);
      window.removeEventListener("pointercancel", drag.lost);
      box?.removeEventListener("touchmove", onTouchMove);
    };
  }, [drag]);

  const phase = usePhase();
  const regionAt = Array.from({ length: steps }, (_, step) => regions.find((each) => each.start <= step && step < each.start + each.length));
  return (
    <div ref={boxRef} {...gridProps} onPointerDown={drag.down} onContextMenu={(event) => event.preventDefault()}>
      {rows.map(({ key, label, strong }, row) => (
        <div className="row" key={key} data-root={strong || undefined}>
          <div
            className="label"
            onPointerDown={(event) => {
              const pitch = keyPitch(row);
              if (pitch) pressKey(engine, pitch, "chords", event);
            }}
          ><span>{label}</span></div>
          <div className="cells" data-row={row} style={columns(steps)}>
            {regionAt.map((region, step) => {
              const pitch = region?.pitchOf(row);
              const place = { gridColumn: step + 1, gridRow: 1 };
              // 置けない所は、線だけつなげる
              if (!region || !pitch) return <span key={step} className={cellClass(step, phase)} data-off="" style={place} />;
              return (
                <button
                  key={step}
                  type="button"
                  className={cellClass(step, phase)}
                  data-here={region.here || undefined}
                  data-shade={shade?.(step) || undefined}
                  style={place}
                  aria-label={`${region.name}の${pitch}、${stepName(step, phase)}に置く`}
                  onClick={(event) => {
                    // マウスと指はポインター側で扱う
                    if (clickedByKey(event)) void put(region, region.notes, { row, start: step - region.start, length: 1 });
                  }}
                  {...rovingCell(row, step, cursorCol(row), onCursor)}
                >
                  {step === region.start && <small>{pitch}</small>}
                </button>
              );
            })}
            {regions.flatMap((region) =>
              (preview?.id === region.id ? preview.notes : region.notes)
                .filter((note) => note.row === row)
                .map((note) => {
                  const start = region.start + note.start;
                  const pitch = region.pitchOf(row);
                  return (
                    <button
                      key={`${region.id}:${note.start}`}
                      type="button"
                      className="chord-note"
                      data-region={region.id}
                      data-chord={region.chord}
                      data-start={note.start}
                      style={{ left: `${(start / steps) * 100}%`, width: `${(note.length / steps) * 100}%` }}
                      aria-label={`${pitch}、${stepName(start, phase)}、長さ${note.length}。押すと消す`}
                      onClick={(event) => {
                        if (clickedByKey(event)) void save(region, region.notes.filter((each) => !same(each, note)));
                      }}
                    >
                      {note.length > 1 && pitch}
                      <span className="chord-grip" aria-hidden="true" />
                    </button>
                  );
                }),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
