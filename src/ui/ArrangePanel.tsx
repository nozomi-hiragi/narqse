import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { allPatterns, isArranged } from "../core/patterns";
import { ARRANGEMENT_MAX, PATTERN_IDS, PATTERN_NAME_MAX, type PatternId, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { useThrough } from "./useThrough";
import "./arrange.css";

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
const blur = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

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

/** パターンを増やして、並べて1曲にする。増やすまでは1行だけ出す。 */
export function ArrangePanel({ song, engine, act }: { song: Song; engine: Engine; act: Act }) {
  const through = useThrough(engine, song);
  const playing = usePlayingEntry(engine);
  const [chosen, setChosen] = useState<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [song.patternId]);
  const order = useRef<HTMLOListElement>(null);
  // 鳴っている所が行からはみ出したら、行の中だけを横に動かす
  useEffect(() => {
    const list = order.current;
    const item = playing === null ? undefined : (list?.children[playing] as HTMLElement | undefined);
    if (!list || !item) return;
    const left = item.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + item.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left;
  }, [playing]);

  if (!isArranged(song)) {
    return (
      <div className="arrange-simple">
        <button type="button" onClick={(event) => { blur(event); void act("add_pattern"); }}>
          ＋ パターンを増やす
        </button>
        <span className="hint">Aメロやサビを作り、並べて1曲にできます。</span>
      </div>
    );
  }

  const patterns = allPatterns(song);
  const names = new Map(patterns.map((p) => [p.id, p.name]));
  const label = (id: PatternId) => (names.get(id) ? `${id} ${names.get(id)}` : id);
  const { arrangement } = song;
  const at = chosen !== null && chosen < arrangement.length ? chosen : null;
  const full = patterns.length >= PATTERN_IDS.length;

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
  const rename = () => {
    if (draft !== null && draft.trim() !== song.patternName) void act("rename_pattern", { name: draft });
    setDraft(null);
  };

  return (
    <section className="panel arrange" aria-label="パターンと並び">
      <div className="arrange-row">
        <h2>パターン</h2>
        <div className="arrange-chips" role="group" aria-label="編集するパターン">
          {patterns.map(({ id }) => (
            <button
              key={id}
              type="button"
              className="arrange-chip"
              aria-pressed={id === song.patternId}
              onClick={(event) => { blur(event); void act("select_pattern", { id }); }}
            >
              {label(id)}
            </button>
          ))}
        </div>
        <button type="button" aria-label="空のパターンを足す" disabled={full} onClick={(event) => { blur(event); void act("add_pattern"); }}>
          ＋
        </button>
        <button type="button" disabled={full} onClick={(event) => { blur(event); void act("add_pattern", { copy: true }); }}>
          複製
        </button>
        {draft === null ? (
          <button type="button" onClick={() => setDraft(song.patternName)}>名前</button>
        ) : (
          <input
            autoFocus
            aria-label={`パターン${song.patternId}の名前`}
            placeholder="サビ など"
            maxLength={PATTERN_NAME_MAX}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={rename}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") rename();
              if (event.key === "Escape") setDraft(null);
            }}
          />
        )}
        <button type="button" disabled={patterns.length === 1} onClick={(event) => { blur(event); void act("remove_pattern"); }}>
          削除
        </button>
        <span className="arrange-modes" role="group" aria-label="再生のしかた">
          <button type="button" className="arrange-mode" aria-pressed={!through} onClick={(event) => { blur(event); engine.setPlayMode("pattern"); }}>
            このパターンをくり返す
          </button>
          <button type="button" className="arrange-mode" aria-pressed={through} onClick={(event) => { blur(event); engine.setPlayMode("song"); }}>
            並びを通しで再生
          </button>
        </span>
      </div>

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
        <button
          type="button"
          disabled={arrangement.length >= ARRANGEMENT_MAX}
          onClick={(event) => {
            blur(event);
            setChosen(arrangement.length);
            void arrange([...arrangement, song.patternId]);
          }}
        >
          ＋ {song.patternId}を足す
        </button>
        <span className="arrange-edit">
          <button type="button" aria-label="選んだ所を左へ" disabled={at === null || at === 0} onClick={() => move(at!, -1)}>
            ◀
          </button>
          <button type="button" aria-label="選んだ所を右へ" disabled={at === null || at === arrangement.length - 1} onClick={() => move(at!, 1)}>
            ▶
          </button>
          <button type="button" disabled={at === null || arrangement.length === 1} onClick={() => remove(at!)}>
            並びから外す
          </button>
        </span>
      </div>
    </section>
  );
}
