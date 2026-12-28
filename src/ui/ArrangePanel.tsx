import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { allPatterns, isArranged } from "../core/patterns";
import { ARRANGEMENT_MAX, type PatternId, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { blurOnMouse as blur } from "./blur";
import { useCompact } from "./layoutState";
import { PatternBar, patternLabel } from "./PatternBar";
import { useThrough } from "./useThrough";
import "./arrange.css";

/** 通し再生で今鳴っている、並びの中の位置。 */
function usePlayingEntry(engine: Engine): number | null {
  const [entry, setEntry] = useState<number | null>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setEntry(engine.playingEntry());
      frame = requestAnimationFrame(tick);
    };
    const watch = () => {
      cancelAnimationFrame(frame);
      if (engine.isPlaying()) tick();
      else setEntry(null);
    };
    watch();
    const unsubscribe = engine.subscribe(watch);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [engine]);
  return entry;
}

/** パターンを並べて1曲にする行。パターンを増やすまでは出さない。せまい画面では、パターンのタブもここに出す。 */
export function ArrangePanel({ song, engine, act }: { song: Song; engine: Engine; act: Act }) {
  const through = useThrough(engine, song);
  const playing = usePlayingEntry(engine);
  const [chosen, setChosen] = useState<number | null>(null);
  const compact = useCompact();
  const order = useRef<HTMLOListElement>(null);
  // 鳴っている所が行からはみ出したら、行の中だけを横に動かす
  useEffect(() => {
    const list = order.current;
    const item = playing === null ? undefined : (list?.children[playing] as HTMLElement | undefined);
    if (!list || !item) return;
    // せまい画面では、並びではなく行のほうが横に動く
    const row = list.scrollWidth > list.clientWidth ? list : list.parentElement!;
    const at = item.getBoundingClientRect();
    const view = row.getBoundingClientRect();
    if (at.left < view.left || at.right > view.right) row.scrollLeft += at.left - view.left;
  }, [playing]);

  if (!isArranged(song)) return null;

  const patterns = allPatterns(song);
  const label = (id: PatternId) => patternLabel(patterns.find((p) => p.id === id)!);
  const { arrangement } = song;
  const at = chosen !== null && chosen < arrangement.length ? chosen : null;

  const arrange = (next: readonly PatternId[]) => act("set_arrangement", { arrangement: next });
  const move = (from: number, delta: number) => {
    const to = from + delta;
    if (to < 0 || to >= arrangement.length) return;
    const next = [...arrangement];
    next.splice(to, 0, ...next.splice(from, 1));
    setChosen(to);
    void arrange(next);
  };
  const remove = (index: number) => {
    if (arrangement.length === 1) return;
    setChosen(Math.min(index, arrangement.length - 2));
    void arrange(arrangement.filter((_, i) => i !== index));
  };
  const onChipKey = (index: number) => (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove(index);
      return;
    }
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!delta) return;
    event.preventDefault();
    const list = event.currentTarget.closest("ol");
    const focus = () => list?.querySelectorAll("button")[index + delta]?.focus();
    if (event.shiftKey) {
      move(index, delta);
      requestAnimationFrame(focus);
    } else focus();
  };
  return (
    <section className="panel arrange" aria-label="パターンと並び">
      {compact && <PatternBar song={song} act={act} />}
      <div className="arrange-row">
        <h2>並び</h2>
        <ol className="arrange-chips arrange-order" ref={order}>
          {arrangement.map((id, index) => (
            <li key={index}>
              <button
                type="button"
                className="arrange-chip"
                aria-pressed={index === at}
                aria-current={index === playing ? "true" : undefined}
                aria-label={`${index + 1}番目 ${label(id)}${index === playing ? "、再生中" : ""}`}
                onClick={(event) => {
                  blur(event);
                  setChosen(index);
                  void act("select_pattern", { id });
                }}
                onKeyDown={onChipKey(index)}
              >
                {index === playing && <span aria-hidden="true">▶ </span>}
                {label(id)}
              </button>
            </li>
          ))}
        </ol>
        <select
          className="arrange-add"
          aria-label="並びに足す"
          value=""
          disabled={arrangement.length >= ARRANGEMENT_MAX}
          onChange={(event) => {
            setChosen(arrangement.length);
            void arrange([...arrangement, event.target.value as PatternId]);
          }}
        >
          <option value="">＋ 並びに足す</option>
          {patterns.map(({ id }) => <option key={id} value={id}>{label(id)}</option>)}
        </select>
        {at !== null && (
          <span className="arrange-edit">
            <button type="button" aria-label="選んだ所を左へ" disabled={at === 0} onClick={() => move(at, -1)}>←</button>
            <button type="button" aria-label="選んだ所を右へ" disabled={at === arrangement.length - 1} onClick={() => move(at, 1)}>→</button>
            <button type="button" aria-label="並びから外す" disabled={arrangement.length === 1} onClick={() => remove(at)}>外す</button>
          </span>
        )}
        <label className="arrange-through">
          <input type="checkbox" checked={through} onClick={blur} onChange={(event) => engine.setPlayMode(event.target.checked ? "song" : "pattern")} />
          並びを通して再生
        </label>
      </div>
    </section>
  );
}
