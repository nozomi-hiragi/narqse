import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from "react";
import { scaleRole } from "../core/keys";
import { changeGroup, semitones } from "../core/noteGroup";
import {
  BASS_SOUNDS, MELODY_SOUNDS, MELODY_SOUND_NAMES, NOTE_PART_NAMES, PITCHES, isBlackKey, notesOverlap, pitchName, solfege,
  songSteps, type Note, type NotePart, type Pitch, type Song, type SongKey,
} from "../core/song";
import { releaseTail } from "../audio/voices";
import type { Engine } from "../core/types";
import type { PitchListener } from "../hum/listener";
import { addedNotes, shownRows, usedRange } from "../live/melodyRange";
import { midiToPitch } from "../live/pitch";
import type { Act } from "./App";
import { AGAIN_MS, blurOnMouse, clickedByKey } from "./blur";
import { createEdgeScroll } from "./edgeScroll";
import {
  Playhead, Ruler, VolumeSlider, bodyTop, cellClass, columns, rovingCell, Sheet, showRow, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";
import { centering, Fold, useLabelWidth } from "./Fold";
import { listen, NOTE_SECONDS, pressKey } from "./listen";
import { noteSelection, noteKey, selectedIn, useSelectedNotes } from "./noteSelection";
import { usePhase } from "./phase";
import { octaveStore, PickOverlay, pickWhilePlayingStore, usePickFollow } from "./PickOverlay";
import { useScaleOnly } from "./scaleOnly";
import { useStore } from "./store";
import { runUiAction } from "./uiActions";
import "./melody-grid.css";

/** 指で長く押したと見なすまでの時間。 */
const LONG_PRESS_MS = 350;
/** これより指が動いたら、スクロールと見なす。 */
const SLOP_PX = 10;
/** 鳴らした音が、スピーカーからマイクを通って届くまでの遅れ。 */
const ROUND_TRIP_MS = 200;
/** マウスでこれより動いたら、音符をつかんで動かしたと見なす。 */
const MOVE_PX = 4;
interface Drag {
  pointerId: number;
  /** 入れる高さ。音程モードでまだ何も拾っていなければnull。 */
  pitch: Pitch | null;
  start: number;
  end: number;
  /** 音符の上で押し始めたら、離したときに消す。 */
  removing: boolean;
  /** 置いたばかりの音符を、すぐにもう一度押した。動かさずに離しても消さない。 */
  again: boolean;
  /** つかんだ音符。動かしたら、消さずに to へ移す。 */
  held: Note | null;
  to: { pitch: Pitch; start: number; length: number } | null;
  /** 選んだ音符のどれかをつかんだとき、一緒に変わる全部。 */
  group: readonly Note[];
  /** Shiftを押しながらのドラッグで囲んでいる四角。.body の中の位置（px）。 */
  box: { x: number; y: number; toX: number; toY: number } | null;
  /** 音符の右の端をつかんだ。動かすと、移さずに長さを変える。 */
  sizing: boolean;
  /** 指で押した直後。タップかスクロールか、まだ分からないので、伸ばさず仮表示もしない。 */
  waiting: boolean;
  x: number;
  y: number;
  /** 押したときに、もう音を鳴らした。 */
  heard: boolean;
}

interface RowHandlers {
  /** 左の音名を押した。 */
  key(pitch: Pitch, event: PointerEvent<HTMLElement>): void;
  add(note: Note): void;
  remove(pitch: Pitch, step: number): void;
  down(pitch: Pitch, step: number, held: Note | null, event: PointerEvent<HTMLElement>): void;
  move(steps: number, event: PointerEvent<HTMLElement>): void;
  up(event: PointerEvent<HTMLElement>): void;
  cancel(event: PointerEvent<HTMLElement>): void;
}

function stepFromPointer(event: PointerEvent<HTMLElement>, steps: number): number {
  const rect = event.currentTarget.getBoundingClientRect();
  const step = Math.floor(((event.clientX - rect.left) / rect.width) * steps);
  return Math.min(steps - 1, Math.max(0, step));
}

const IROHA: Record<string, string> = { C: "ハ", D: "ニ", E: "ホ", F: "ヘ", G: "ト", A: "イ", B: "ロ" };
/** 行の名前。ドレミ、イロハ、ABC の順。 */
function rowNames(pitch: Pitch): [string, string, string] {
  const sharp = isBlackKey(pitch) ? "♯" : "";
  return [
    solfege(pitch).replace("ファ", "ﾌｧ").replace("#", "♯"),
    `${IROHA[pitch.charAt(0)]}${sharp}`,
    pitch.replace("#", "♯"),
  ];
}

/** 行に渡す、キーの文字列。 */
const keysText = (keys: readonly SongKey[]) => keys.map(({ start, key, scale }) => `${start}:${key}:${scale}`).join();
const parseKeys = (text: string) =>
  text.split(",").map((each) => {
    const [start, key, scale] = each.split(":");
    return { start: Number(start), key, scale } as SongKey;
  });

/**
 * 中身が変わった行だけを描き直す。そのため、音符は "開始:長さ" を並べた文字列で受け取る。
 * other はもう一方の列の音符で、薄く見せるだけ。
 * 行が多いので、見えていない行（drawn が false）のマスは作らない。
 */
const MelodyRow = memo(function MelodyRow({
  pitch, row, steps, keys, drawn, outside, notes, other, previews, chosen, cursorCol, onCursor, handlers, lit, lifted,
}: {
  pitch: Pitch;
  row: number;
  steps: number;
  keys: string;
  drawn: boolean;
  /** 音符のある高さの外。段を閉じると隠れる。 */
  outside: boolean;
  notes: string;
  other: string;
  /** 仮表示。notes と同じ書き方。 */
  previews: string;
  /** 選んでいる音符の始まりを並べたもの。 */
  chosen: string;
  cursorCol: number;
  onCursor(row: number, col: number): void;
  handlers: RowHandlers;
  /** 音程モードで拾っている行は live、声が途切れた最後の行は last。 */
  lit?: "live" | "last";
  /** 動かしている音符の、元の始まりを並べたもの。 */
  lifted: string;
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
  const preview = parse(previews);
  const has = (joined: string, start: number) => joined !== "" && joined.split(",").includes(String(start));
  const bar = (note: Note) => ({
    left: `${(note.start / steps) * 100}%`,
    width: `${(note.length / steps) * 100}%`,
  });

  const phase = usePhase();
  const roles = parseKeys(keys).map((key) => ({ start: key.start, role: scaleRole(pitch, key) }));
  const roleAt = (step: number) => roles.findLast(({ start }) => start <= step)!.role;
  // どのキーでも同じ役目なら、名前にも色を付ける
  const always = roles.every(({ role }) => role === roles[0]!.role) ? roles[0]!.role : "in";

  return (
    <div className={`row${pitch.startsWith("C") && !isBlackKey(pitch) ? " octave" : ""}${outside ? " outside" : ""}`} data-role={always} data-lit={lit}>
      <div className="label" onPointerDown={(event) => handlers.key(pitch, event)}>
        {rowNames(pitch).map((name, index) => <span key={index}><span>{name}</span></span>)}
      </div>
      <div
        className="cells"
        style={columns(steps)}
        onPointerDown={(event) => {
          const step = stepFromPointer(event, steps);
          handlers.down(pitch, step, noteAt(step) ?? null, event);
        }}
        onPointerMove={(event) => handlers.move(steps, event)}
        onPointerUp={handlers.up}
        onPointerCancel={handlers.cancel}
        onLostPointerCapture={handlers.cancel}
        // 長押しでメニューが出ると、伸ばせなくなる
        onContextMenu={(event) => event.preventDefault()}
      >
        {drawn && Array.from({ length: steps }, (_, step) => {
          const note = noteAt(step);
          return (
            <button
              key={step}
              type="button"
              className={`${cellClass(step, phase)} ${roleAt(step)}`}
              aria-label={`${pitchName(pitch)} ${stepName(step, phase)}${note ? `、長さ${note.length}の音符` : ""}`}
              aria-pressed={note !== undefined}
              // マウスとタッチはポインター側で扱う
              onClick={(event) => {
                if (!clickedByKey(event)) return;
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
            className={`note${has(lifted, note.start) || preview.some((each) => notesOverlap(each, note)) ? " replaced" : ""}${has(chosen, note.start) ? " chosen" : ""}`}
            style={bar(note)}
            aria-hidden="true"
          >
            <span className="note-grip" />
          </div>
        ))}
        {preview.map((note) => <div key={`preview:${note.start}`} className="note preview" style={bar(note)} aria-hidden="true" />)}
      </div>
    </div>
  );
});

/** 音符のある高さ（なければ真ん中の音）の行を、真ん中に出す。 */
function reveal(scroller: HTMLElement, rows: readonly Pitch[], notes: readonly Note[]): void {
  const body = scroller.querySelector<HTMLElement>(".body");
  if (!body || scroller.scrollHeight <= scroller.clientHeight) return;
  const { low, high } = usedRange(notes);
  const inside = [...body.querySelectorAll<HTMLElement>(":scope > .row")].filter((_, i) => {
    const at = PITCHES.indexOf(rows[i]!);
    return low <= at && at <= high;
  });
  const [first] = inside;
  const last = inside.at(-1);
  if (!first || !last) return;
  const center = (first.offsetTop + last.offsetTop + last.offsetHeight) / 2;
  scroller.scrollTop = center - (scroller.clientHeight - bodyTop(scroller, body)) / 2;
}

/** 見える所の外に、先に作っておく幅（px）と、作り直さずに待つ幅。 */
const AHEAD_PX = 400;
const SPARE_PX = 150;

/** 見えている行の範囲。スクロールに合わせて変わる。 */
function useDrawnRows(ref: RefObject<HTMLElement | null>, open: boolean, content: string): readonly [number, number] {
  const [range, setRange] = useState<readonly [number, number]>([0, -1]);
  useLayoutEffect(() => {
    const scroller = ref.current;
    const body = scroller?.querySelector<HTMLElement>(".body");
    if (!open || !scroller || !body) return;
    const rows = [...body.querySelectorAll<HTMLElement>(":scope > .row")];
    /** 下の端が y より下にある、最初の行。 */
    const rowAt = (y: number) => {
      let from = 0;
      let to = rows.length - 1;
      while (from < to) {
        const middle = (from + to) >> 1;
        if (rows[middle]!.offsetTop + rows[middle]!.offsetHeight > y) to = middle;
        else from = middle + 1;
      }
      return from;
    };
    const update = () => {
      const { scrollTop: top, clientHeight } = scroller;
      const around = (px: number) => [rowAt(top - px), rowAt(top + clientHeight + px)] as const;
      const [first, last] = around(SPARE_PX);
      setRange((current) => (current[0] <= first && last <= current[1] ? current : around(AHEAD_PX)));
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [ref, open, content]);
  return range;
}

/** 3つの名前の列を、それぞれ一番長い名前の幅にそろえる。 */
function useNameColumns(ref: RefObject<HTMLElement | null>, open: boolean, content: string): void {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!open || !root) return;
    const widths = [0, 0, 0];
    for (const label of root.querySelectorAll(".body .label")) {
      [...label.children].forEach((column, i) => {
        widths[i] = Math.max(widths[i]!, column.firstElementChild!.getBoundingClientRect().width);
      });
    }
    widths.forEach((width, i) => root.style.setProperty(`--name-${i + 1}`, `${Math.ceil(width)}px`));
  }, [ref, open, content]);
}

/** その高さの音符を、行に渡す文字列にする。 */
function rowNotes(notes: readonly Note[], pitch: Pitch): string {
  return notes
    .filter((note) => note.pitch === pitch)
    .map((note) => `${note.start}:${note.length}`)
    .join(",");
}

/** その高さの音符の始まりを、行に渡す文字列にする。 */
const startsIn = (notes: readonly Note[], pitch: Pitch) => notes.filter((note) => note.pitch === pitch).map(({ start }) => start).join(",");

/** つかんだ音符の動きを、選んだ全部に当てはめる形にする。 */
const groupChange = (held: Note, to: Note, sizing: boolean) =>
  sizing ? { longer: to.length - held.length } : { up: semitones(held.pitch, to.pitch), by: to.start - held.start };

/** メロディかベースの段。part の音符を打ち込み、もう一方は薄く出す。 */
export function MelodyGrid({ song, part, open, engine, playing, act, songKey, listener }: {
  song: Song;
  /** 段が開いているか。閉じている間は、細く見せるだけ。 */
  open: boolean;
  part: NotePart;
  engine: Engine;
  playing: boolean;
  act: Act;
  /** 曲やパターンが替わると変わる値。 */
  songKey: string;
  listener: PitchListener;
}) {
  const steps = songSteps(song);
  const name = NOTE_PART_NAMES[part];
  const notes = song[part];
  const chosen = useSelectedNotes(part, notes);
  const otherPart = part === "bass" ? "melody" : "bass";
  const others = song[otherPart];
  const scrollRef = useSyncedScroll();
  const [scaleOnly, setScaleOnly] = useScaleOnly(part);
  // 続けて届くポインターのイベントで古い値を読まないよう、refを正とする
  const dragRef = useRef<Drag | null>(null);
  // 音程モード。光っている行と、タップで入る高さは同じ値を使う
  const heard = useSyncExternalStore(listener.subscribe, listener.getState);
  const octave = useStore(octaveStore);
  const pickWhilePlaying = useStore(pickWhilePlayingStore);
  const picking = open && heard.phase !== "off";
  const lit = !picking || heard.note === null ? null : midiToPitch(heard.note + 12 * octave);
  const pickRef = useRef({ picking, lit });
  pickRef.current = { picking, lit };
  const [missed, setMissed] = useState(0);
  const endMissed = useCallback(() => setMissed(0), []);
  const shownLit = usePickFollow(scrollRef, lit, scaleOnly);
  // スケールから外れた行でも、音符があるものや光っているものは隠さない
  const rows = shownRows(
    song.keys,
    scaleOnly,
    new Set([...notes, ...others].map(({ pitch }) => pitch).concat(shownLit ?? [])),
  );
  const rowsText = rows.join();
  const keys = keysText(song.keys);
  const used = usedRange(notes);
  const isOutside = (pitch: Pitch) => {
    const at = PITCHES.indexOf(pitch);
    return at < used.low || at > used.high;
  };
  useNameColumns(scrollRef, open, rowsText);
  useLabelWidth(scrollRef, open, rowsText);
  const { cursorCol, onCursor, gridProps } = useRovingGrid(rows.length, steps);
  const [drag, setDragState] = useState<Drag | null>(null);
  const edgeRef = useRef<ReturnType<typeof createEdgeScroll>>(undefined);
  const longPress = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setDrag = useCallback((next: Drag | null) => {
    if (!next) {
      clearTimeout(longPress.current);
      edgeRef.current?.stop();
    }
    dragRef.current = next;
    setDragState(next);
  }, []);

  // 開いたときと、曲やパターンが替わったときは、音符のある所を真ん中に出す
  const latest = useRef({ rows, notes });
  latest.current = { rows, notes };
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!open || !scroller) return;
    const center = () => reveal(scroller, latest.current.rows, latest.current.notes);
    centering.set(scroller, center);
    center();
    // Tabで入ったときも、真ん中の行から始める
    const { low, high } = usedRange(latest.current.notes);
    const middle = latest.current.rows.findIndex((pitch) => PITCHES.indexOf(pitch) <= (low + high) / 2);
    if (!scroller.contains(document.activeElement)) onCursor(Math.max(0, middle), 0);
  }, [scrollRef, songKey, open, scaleOnly, onCursor]);

  // 曲やパターンが替わったときと、段を閉じたときは、選択をやめる
  useEffect(() => () => {
    if (noteSelection.get().part === part) noteSelection.set(part, []);
  }, [part, songKey, open]);
  const choosing = chosen.length > 0;
  useEffect(() => {
    if (!choosing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, select, textarea, dialog, [contenteditable]")) return;
      const removing = event.key === "Delete" || event.key === "Backspace";
      if (!removing && event.key !== "Escape") return;
      // 弾くキーなど、ほかの割り当てには渡さない
      event.preventDefault();
      event.stopImmediatePropagation();
      if (dragRef.current) return;
      const group = selectedIn(part, latest.current.notes);
      noteSelection.set(part, []);
      if (removing && group.length > 0) void act("change_notes", { part, notes: group.map(({ pitch, start }) => ({ pitch, start })), remove: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [choosing, part, act]);

  // 見えない所に音符が足されたら、見える所まで動かす
  const seen = useRef({ songKey, notes });
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { songKey, notes };
    if (!open || before.songKey !== songKey || dragRef.current) return;
    const added = addedNotes(before.notes, notes).at(-1);
    const row = added && scrollRef.current?.querySelectorAll<HTMLElement>(".body > .row")[latest.current.rows.indexOf(added.pitch)];
    if (row) showRow(scrollRef.current!, row);
  }, [scrollRef, songKey, notes, open]);

  // 上の2つで動かしたあとの位置で調べる
  const [firstDrawn, lastDrawn] = useDrawnRows(scrollRef, open, rowsText);

  // フォーカスのあるマスの行がなくなったら、Tabで止まるマスへ移す（移さないと、次のSpaceが再生になる）
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (focused.current && !focused.current.isConnected && document.activeElement === document.body) {
      scrollRef.current?.querySelector<HTMLElement>('.body [tabindex="0"]')?.focus();
    }
    const active = document.activeElement;
    focused.current = active && scrollRef.current?.querySelector(".body")?.contains(active) ? active : null;
  });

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
      edgeRef.current?.stop();
    };
  }, [scrollRef]);

  // 音を止めてから、余韻がマイクに届き終わるまで。音色で長さが違う
  const ringRef = useRef(0);
  ringRef.current = releaseTail(part === "bass" ? song.bassSound : song.melodySound) * 1000 + ROUND_TRIP_MS;
  const sound = useCallback(
    (pitch: Pitch) => {
      // 音程モードでは、鳴らした音をマイクが拾わないように、その間だけ聞き流す
      // 前の音名を止めると ignore が呼ばれるので、鳴らしたあとに決める
      listen(engine, [pitch], part);
      listener.ignore(NOTE_SECONDS * 1000 + ringRef.current);
    },
    [engine, listener, part],
  );
  const add = useCallback(
    async (note: Note, heard = false) => {
      if (await act("add_note", { ...note, part }) && !heard) sound(note.pitch);
    },
    [act, sound, part],
  );

  // 行を描き直さないように、中の関数は最初の1回だけ作る（act と engine と part は変わらない）
  const [handlers] = useState<RowHandlers>(() => {
    const remove = (pitch: Pitch, step: number) => void act("remove_note", { pitch, step, part });
    let point = { x: 0, y: 0, total: 1 };
    /** 最後に置いた音符と、その時刻。 */
    let placed: { pitch: Pitch; start: number; at: number } | null = null;
    /** 四角に少しでも入っている音符を選ぶ。 */
    const frame = () => {
      const current = dragRef.current;
      const body = scrollRef.current?.querySelector<HTMLElement>(".body");
      if (!current?.box || !body) return;
      const base = body.getBoundingClientRect();
      const box = { ...current.box, toX: point.x - base.left, toY: point.y - base.top };
      setDrag({ ...current, box });
      const [left, right] = [Math.min(box.x, box.toX), Math.max(box.x, box.toX)].map((x) => x + base.left) as [number, number];
      const [top, bottom] = [Math.min(box.y, box.toY), Math.max(box.y, box.toY)].map((y) => y + base.top) as [number, number];
      const inside = new Set<Pitch>();
      let cells: DOMRect | undefined;
      body.querySelectorAll<HTMLElement>(":scope > .row").forEach((element, i) => {
        const row = element.getBoundingClientRect();
        if (row.height === 0 || row.bottom <= top || row.top >= bottom) return;
        inside.add(latest.current.rows[i]!);
        cells ??= element.querySelector(".cells")!.getBoundingClientRect();
      });
      const found = cells;
      const at = (step: number) => found!.left + (step / point.total) * found!.width;
      noteSelection.set(part, found ? latest.current.notes.filter((note) => inside.has(note.pitch) && at(note.start) < right && at(note.start + note.length) > left) : []);
    };
    /** つかんだ音符の行き先を、今のマウスや指の位置から決める。 */
    const aim = () => {
      const current = dragRef.current;
      const elements = [...(scrollRef.current?.querySelectorAll<HTMLElement>(".body > .row") ?? [])];
      if (!current?.held || elements.length === 0) return;
      const found = elements.findIndex((element) => point.y < element.getBoundingClientRect().bottom);
      const row = found < 0 ? elements.length - 1 : found;
      const pitch = latest.current.rows[row];
      const box = elements[row]!.querySelector(".cells")!.getBoundingClientRect();
      if (pitch === undefined) return;
      const step = Math.floor(((point.x - box.left) / box.width) * point.total);
      const { held } = current;
      if (current.sizing) {
        const length = Math.min(point.total, Math.max(held.start + 1, step + 1)) - held.start;
        if (current.to?.length !== length) setDrag({ ...current, to: { ...held, length } });
        return;
      }
      const start = Math.min(point.total - held.length, Math.max(0, step - (current.start - held.start)));
      if (current.to?.pitch === pitch && current.to.start === start) return;
      const before = current.to?.pitch ?? held.pitch;
      setDrag({ ...current, to: { pitch, start, length: held.length } });
      if (pitch !== before) sound(pitch);
    };
    const edge = createEdgeScroll(() => (dragRef.current?.box ? frame() : aim()));
    edgeRef.current = edge;
    return {
      key(pitch, event) {
        if (pressKey(engine, pitch, part, event, () => listener.ignore(ringRef.current))) listener.ignore(Infinity);
      },
      add: (note) => void add(note),
      remove,
      down(pitch, step, held, event) {
        const removing = held !== null;
        if (event.button !== 0 || dragRef.current) return;
        const { pointerId, clientX: x, clientY: y } = event;
        const touch = event.pointerType !== "mouse";
        // 指の場合は、ブラウザが自動でつかむ。つかみ直すと lostpointercapture が届いて取り消される
        if (!touch) event.currentTarget.setPointerCapture(pointerId);
        const group = held ? selectedIn(part, latest.current.notes) : [];
        const grouped = held !== null && group.some((note) => noteKey(note) === noteKey(held));
        if (event.shiftKey && !touch) {
          const base = scrollRef.current!.querySelector(".body")!.getBoundingClientRect();
          const box = { x: x - base.left, y: y - base.top, toX: x - base.left, toY: y - base.top };
          setDrag({ pointerId, pitch, start: step, end: step, removing, again: false, held, to: null, group: [], box, sizing: false, waiting: false, x, y, heard: true });
          return;
        }
        // 選んでいない所を押したら、選択をやめる
        if (!grouped) noteSelection.set(part, []);
        // 音程モードで空いたマスを押したら、押した行ではなく、この瞬間に光っている高さ
        const { picking, lit } = pickRef.current;
        // 指だとスクロールかもしれないので、離して置いたときに鳴らす
        const target = picking ? lit : pitch;
        const heard = !touch && !removing && target !== null;
        if (heard) sound(target);
        const again = held !== null && placed?.pitch === held.pitch && placed.start === held.start && event.timeStamp - placed.at < AGAIN_MS;
        setDrag({ pointerId, pitch: picking && !removing ? lit : pitch, start: step, end: step, removing, again, held, to: null, group: grouped ? group : [], box: null, sizing: held !== null && (event.target as HTMLElement).closest(".note-grip") !== null, waiting: touch, x, y, heard });
        if (!touch) return;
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
        if (current.box) {
          const { x, y, toX, toY } = current.box;
          if (x === toX && y === toY && Math.hypot(event.clientX - current.x, event.clientY - current.y) <= MOVE_PX) return;
          point = { x: event.clientX, y: event.clientY, total };
          edge.at(scrollRef.current, point.x, point.y);
          frame();
          return;
        }
        if (current.held) {
          if (!current.to && Math.hypot(event.clientX - current.x, event.clientY - current.y) <= MOVE_PX) return;
          point = { x: event.clientX, y: event.clientY, total };
          edge.at(scrollRef.current, point.x, point.y);
          aim();
          return;
        }
        const end = Math.max(current.start, stepFromPointer(event, total));
        if (end !== current.end) setDrag({ ...current, end });
      },
      up(event) {
        const current = dragRef.current;
        if (!current || current.pointerId !== event.pointerId) return;
        setDrag(null);
        const { held, to, group, box } = current;
        if (box) {
          // 動かさずに離したら、その音符だけを選択に足すか外す
          if (box.x === box.toX && box.y === box.toY) {
            const now = selectedIn(part, latest.current.notes);
            const rest = held ? now.filter((note) => noteKey(note) !== noteKey(held)) : [];
            noteSelection.set(part, held && rest.length === now.length ? [...now, held] : rest);
          }
          return;
        }
        if (held && to && group.length > 1) {
          const change = groupChange(held, to, current.sizing);
          if (Object.values(change).every((each) => each === 0)) return;
          noteSelection.set(part, changeGroup(group, change, point.total));
          void act("change_notes", { part, notes: group.map(({ pitch, start }) => ({ pitch, start })), ...change });
          return;
        }
        if (held && to) {
          // 元の場所へ戻したときは、何もしない
          if (current.sizing) {
            // 同じ所に置き直すと、長さだけが変わる
            if (to.length !== held.length) void add({ ...held, length: to.length }, true);
          } else if (to.pitch !== held.pitch || to.start !== held.start) {
            void act("move_note", { pitch: held.pitch, step: held.start, toPitch: to.pitch, toStart: to.start, part });
          }
        } else if (current.pitch === null) setMissed((count) => count + 1);
        else if (current.removing) {
          if (!current.again) remove(current.pitch, current.start);
        } else {
          placed = { pitch: current.pitch, start: current.start, at: event.timeStamp };
          void add({ pitch: current.pitch, start: current.start, length: current.end - current.start + 1 }, current.heard);
        }
      },
      // スクロールに切り替わったときなどは、何も置かずに仮表示を消す
      cancel(event) {
        if (dragRef.current?.pointerId === event.pointerId) setDrag(null);
      },
    };
  });

  /** 動かしている音符の、行き先と元の場所。 */
  const lifted: readonly Note[] = drag?.held && drag.to ? (drag.group.length > 1 ? drag.group : [drag.held]) : [];
  const previews: readonly Note[] =
    drag?.held && drag.to
      ? drag.group.length > 1 ? changeGroup(drag.group, groupChange(drag.held, drag.to, drag.sizing), steps) : [drag.to]
      : drag && !drag.box && !drag.removing && !drag.waiting && drag.pitch !== null
        ? [{ pitch: drag.pitch, start: drag.start, length: drag.end - drag.start + 1 }]
        : [];

  const sounds = part === "bass" ? BASS_SOUNDS : MELODY_SOUNDS;
  const chooseSound = async (sound: string) => {
    // 再生中の試聴は、engine側で鳴らさない
    if (await act(part === "bass" ? "set_bass_sound" : "set_melody_sound", { sound })) {
      engine.previewNote(part === "bass" ? "C4" : "C5", part);
    }
  };

  return (
    <Fold
      section={part}
      open={open}
      title={name}
      className={part === "bass" ? "melody bass" : "melody"}
      span={rows.filter((pitch) => !isOutside(pitch)).length}
      volume={<VolumeSlider label={`${name}の音量`} target={part} value={song.volumes[part]} act={act} />}
      tools={<>
        <label className="control">
          <span>音色</span>
          <select value={part === "bass" ? song.bassSound : song.melodySound} onChange={(event) => void chooseSound(event.target.value)}>
            {sounds.map((sound) => (
              <option key={sound} value={sound}>{MELODY_SOUND_NAMES[sound]}</option>
            ))}
          </select>
        </label>
        <label className="control" data-hint="スケールから外れる音の行を隠します。音符を置いてある行は残ります。">
          <input type="checkbox" checked={scaleOnly} onChange={(event) => setScaleOnly(event.target.checked)} onClick={blurOnMouse} />
          <span className="scale-only">スケールのみ</span>
        </label>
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
        {picking && (
          <label className="control" data-hint="曲を鳴らしている間も高さを拾います。スピーカーの音を拾わないように、イヤホンを使ってください。">
            <input type="checkbox" checked={pickWhilePlaying} onChange={(event) => pickWhilePlayingStore.set(event.target.checked)} onClick={blurOnMouse} />
            <span>再生中も拾う</span>
          </label>
        )}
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
        <span className="hint" title="押すと音符を置き、右へ伸ばすと長くなります。音符はドラッグで動かせて、右の端をドラッグすると長さが変わり、押すと消えます。Shiftを押しながらドラッグすると四角で囲んで選べ、選んだ音符はまとめて動かしたり、Deleteで消したりできます。Shiftを押しながら音符を押すと、1つずつ足したり外したりできます。">
          <span className="for-mouse">押すと音符、右へドラッグで長く。</span>
          <span className="for-touch">押すと音符、長押ししてから右へ動かすと長く。</span>
          音符はドラッグで移動、右の端で長さ、押すと消えます。
          <span className="for-mouse">Shiftとドラッグで囲んで選択。</span>
        </span>
      </>}
    >
      {open && <PickOverlay listener={listener} state={heard} lit={lit} missed={missed} onMissedEnd={endMissed} resting={playing && !pickWhilePlaying} />}
      <div className="scroll" ref={scrollRef}>
        <Sheet steps={steps}>
          <Ruler steps={steps} engine={engine} playing={playing} act={act} />
          <div
            className="body"
            role="group"
            aria-label={`${name}のマス目`}
            {...gridProps}
          >
            {rows.map((pitch, row) => {
              return (
                <MelodyRow
                  key={pitch}
                  pitch={pitch}
                  row={row}
                  steps={steps}
                  keys={keys}
                  drawn={open ? (firstDrawn <= row && row <= lastDrawn) || cursorCol(row) >= 0 || drag?.held?.pitch === pitch : !isOutside(pitch)}
                  outside={isOutside(pitch)}
                  notes={rowNotes(notes, pitch)}
                  other={rowNotes(others, pitch)}
                  previews={rowNotes(previews, pitch)}
                  chosen={startsIn(chosen, pitch)}
                  cursorCol={cursorCol(row)}
                  onCursor={onCursor}
                  handlers={handlers}
                  lifted={startsIn(lifted, pitch)}
                  lit={picking && pitch === lit ? (heard.live ? "live" : "last") : undefined}
                />
              );
            })}
            {drag?.box && (
              <div
                className="note-box"
                aria-hidden="true"
                style={{
                  left: Math.min(drag.box.x, drag.box.toX),
                  top: Math.min(drag.box.y, drag.box.toY),
                  width: Math.abs(drag.box.toX - drag.box.x),
                  height: Math.abs(drag.box.toY - drag.box.y),
                }}
              />
            )}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </Sheet>
      </div>
    </Fold>
  );
}
