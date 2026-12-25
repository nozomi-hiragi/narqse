import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { countHits } from "../core/drumRows";
import { DRUM_NAMES, DRUM_SHORT_NAMES, DRUM_SOUNDS, songSteps, type DrumSound, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { DrumKitSelect } from "./DrumKitSelect";
import { DrumSoundDialog } from "./DrumSoundDialog";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";
import { drumsSmallStore, resizeDrums, useCompact } from "./layoutState";
import { useStore } from "./store";
import "./drum-grid.css";

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
const blur = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

/** 音の入った行を消した知らせ。after は消したあとの曲で、曲がそこから変わったら出さない。 */
type Removed = { sound: DrumSound; before: Song; after: Song | null; until: number };
const NOTICE_MS = 8000;
// 画面の切り替えでDrumGridが作り直されても、知らせを残す
let kept: Removed | null = null;

function useRemovedNotice(song: Song) {
  const [notice, setNotice] = useState(() => kept);
  const show = useCallback((next: Removed | null) => {
    kept = next;
    setNotice(next);
  }, []);
  useEffect(() => {
    if (!notice) return;
    if (!notice.after) {
      if (song !== notice.before) show({ ...notice, after: song });
      return;
    }
    if (song !== notice.after) return show(null);
    const timer = setTimeout(() => show(null), notice.until - Date.now());
    return () => clearTimeout(timer);
  }, [notice, song, show]);
  return [notice?.after === song ? notice : null, show] as const;
}

/** 中身が変わった行だけを描き直す。pattern は、付いているステップが"1"の文字列。 */
const DrumRow = memo(function DrumRow({ sound, row, pattern, cursorCol, onCursor, toggle, choose }: {
  sound: DrumSound;
  row: number;
  pattern: string;
  cursorCol: number;
  onCursor(row: number, col: number): void;
  toggle(sound: DrumSound, step: number, next: boolean): void;
  choose(sound: DrumSound): void;
}) {
  return (
    <div className="row">
      <button
        type="button"
        className="label drum-name"
        aria-label={`${DRUM_NAMES[sound]} 音を変える`}
        onClick={() => choose(sound)}
      >
        {DRUM_SHORT_NAMES[sound]}
        <span aria-hidden="true">▾</span>
      </button>
      <div className="cells" style={columns(pattern.length)}>
        {Array.from(pattern, (mark, step) => (
          <button
            key={step}
            type="button"
            className={cellClass(step)}
            aria-label={`${DRUM_NAMES[sound]} ${stepName(step)}`}
            aria-pressed={mark === "1"}
            onClick={() => toggle(sound, step, mark !== "1")}
            {...rovingCell(row, step, cursorCol, onCursor)}
          />
        ))}
      </div>
    </div>
  );
});

export function DrumGrid({ song, engine, playing, act }: {
  song: Song;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const scrollRef = useSyncedScroll();
  const rows = song.drumRows;
  const { cursorCol, onCursor, gridProps } = useRovingGrid(rows.length, steps);
  const compact = useCompact();
  const small = useStore(drumsSmallStore);
  const [target, setTarget] = useState<DrumSound | "add" | null>(null);
  const [notice, showNotice] = useRemovedNotice(song);
  // 足した行は一番下に出るので、ドラムの中だけをそこまで動かす
  const added = useRef(false);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (added.current && scroller) scroller.scrollTop = scroller.scrollHeight;
    added.current = false;
  }, [rows, scrollRef]);
  const on = new Set(song.drums.map((hit) => `${hit.sound}:${hit.step}`));

  const toggle = useCallback(
    async (sound: DrumSound, step: number, next: boolean) => {
      if ((await act("set_drum", { sound, step, on: next })) && next) engine.previewDrum(sound);
    },
    [act, engine],
  );

  const pick = async (sound: DrumSound) => {
    const from = target;
    if (from === null) return;
    added.current = from === "add";
    const ok =
      from === sound ||
      (await (from === "add" ? act("add_drum_row", { sound }) : act("change_drum_row", { from, to: sound })));
    if (!ok) {
      added.current = false;
      return;
    }
    setTarget(null);
    engine.hitDrum(sound);
  };

  const remove = async (sound: DrumSound) => {
    setTarget(null);
    showNotice(countHits(song, sound) > 0 ? { sound, before: song, after: null, until: Date.now() + NOTICE_MS } : null);
    if (!(await act("remove_drum_row", { sound }))) showNotice(null);
  };

  return (
    <section className={small ? "panel drums small" : "panel drums"} aria-labelledby="drums-title">
      <div className="panel-head">
        <h2 id="drums-title">ドラム</h2>
        <DrumKitSelect song={song} engine={engine} act={act} />
        <VolumeSlider label="ドラムの音量" target="drums" value={song.volumes.drums} act={act} />
        <button
          type="button"
          className="drum-tool"
          aria-label="行を足す"
          disabled={rows.length === DRUM_SOUNDS.length}
          onClick={(event) => {
            blur(event);
            setTarget("add");
          }}
        >
          {compact ? "＋行" : "＋ 行を足す"}
        </button>
        <button
          type="button"
          className="drum-tool"
          aria-label={small ? "ドラムを大きくする" : "ドラムを小さくする"}
          onClick={(event) => {
            blur(event);
            resizeDrums(!small, compact);
          }}
        >
          {small ? "大きく" : "小さく"}{!compact && "する"}
        </button>
        <span className="hint" title="押すと付き、もう一度で消えます。">押すと付き、もう一度で消えます。</span>
      </div>
      <div className="scroll" ref={scrollRef}>
        <div className="sheet" style={sheetStyle(steps)}>
          <Ruler steps={steps} />
          <div
            className="body"
            role="group"
            aria-label="ドラムのマス目"
            style={{ "--rows": rows.length } as CSSProperties}
            {...gridProps}
          >
            {rows.map((sound, row) => (
              <DrumRow
                // 音を変えてもボタンを作り直さず、フォーカスを残す
                key={row}
                sound={sound}
                row={row}
                pattern={Array.from({ length: steps }, (_, step) => (on.has(`${sound}:${step}`) ? "1" : "0")).join("")}
                cursorCol={cursorCol(row)}
                onCursor={onCursor}
                toggle={toggle}
                choose={setTarget}
              />
            ))}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </div>
      </div>
      <div className="drum-notice" role="status">
        {notice && (
          <>
            <span>{DRUM_NAMES[notice.sound]}の行を消しました</span>
            <button
              type="button"
              onClick={(event) => {
                blur(event);
                void act("undo");
              }}
            >
              元に戻す
            </button>
          </>
        )}
      </div>
      <DrumSoundDialog
        target={target}
        rows={rows}
        onPick={(sound) => void pick(sound)}
        onPreview={(sound) => engine.hitDrum(sound)}
        onRemove={(sound) => void remove(sound)}
        onClose={() => setTarget(null)}
      />
    </section>
  );
}
