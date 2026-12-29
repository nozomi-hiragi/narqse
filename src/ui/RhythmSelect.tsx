import { useMemo, useState, useSyncExternalStore } from "react";
import { inWholeBars } from "../core/edges";
import { applyRhythm, countAllHits, rhythmOf, type Rhythm } from "../core/drumRows";
import type { Song } from "../core/song";
import { DRUM_PATTERN_IDS, DRUM_PATTERNS, drumPatternRhythm } from "../presets/drums";
import { createRhythmStore, nextRhythmName, RHYTHMS_MAX } from "../storage/rhythms";
import type { Act } from "./App";

const rhythmStore = createRhythmStore();
const PRESETS = DRUM_PATTERN_IDS.map((id) => ({ value: `preset:${id}`, name: DRUM_PATTERNS[id].name, rhythm: drumPatternRhythm(id) }));

/** 今のドラムが、そのリズムを入れたものと同じか。 */
function isPlaced(song: Song, rhythm: Rhythm): boolean {
  const placed = inWholeBars(song, (whole) => applyRhythm(whole, rhythm));
  return placed.drumRows.length === song.drumRows.length && JSON.stringify(placed.drums) === JSON.stringify(song.drums);
}

/** リズムを選ぶ。お手本と、自分で保存したリズムが並び、今のリズムの保存もここでする。 */
export function RhythmSelect({ song, act }: { song: Song; act: Act }) {
  const saved = useSyncExternalStore(rhythmStore.subscribe, rhythmStore.get);
  const mine = useMemo(() => saved.map((rhythm) => ({ value: `mine:${rhythm.name}`, name: rhythm.name, rhythm })), [saved]);
  // お手本と同じリズムを保存することもあるので、最後に選んだものを先に調べる
  const [last, setLast] = useState("");
  const shown = useMemo(() => {
    const all = [...PRESETS, ...mine];
    const recent = all.find(({ value }) => value === last);
    return [...(recent ? [recent] : []), ...all].find(({ rhythm }) => isPlaced(song, rhythm));
  }, [song.drums, song.drumRows, song.bars, song.headCut, song.tailCut, mine, last]);
  const removable = mine.find(({ value }) => value === shown?.value);

  const choose = async (value: string) => {
    if (value === "save") {
      const name = nextRhythmName(saved);
      rhythmStore.set([...saved, { name, ...rhythmOf(song) }]);
      setLast(`mine:${name}`);
      return;
    }
    if (value === "remove") {
      rhythmStore.set(saved.filter(({ name }) => name !== removable?.name));
      return;
    }
    const preset = DRUM_PATTERN_IDS.find((id) => value === `preset:${id}`);
    const own = mine.find((each) => each.value === value);
    const ok = preset
      ? await act("apply_drum_pattern", { pattern: preset })
      : own && (await act("apply_rhythm", { bars: own.rhythm.bars, rows: own.rhythm.rows }));
    if (ok) setLast(value);
  };

  return (
    <label className="control" data-hint="選ぶと、今のドラムと置き換わります。元に戻すこともできます。">
      <span>リズム</span>
      <select className="rhythm-select" aria-label="リズム" value={shown?.value ?? ""} onChange={(event) => void choose(event.target.value)}>
        {!shown && <option value="">いまのリズム</option>}
        <optgroup label="プリセット">
          {PRESETS.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
        </optgroup>
        <optgroup label="保存したリズム">
          {mine.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
          {mine.length === 0 && <option disabled>まだありません</option>}
        </optgroup>
        <option value="save" disabled={countAllHits(song.drums) === 0 || saved.length >= RHYTHMS_MAX}>＋ 今のリズムを保存</option>
        {removable && <option value="remove">「{removable.name}」を保存から消す</option>}
      </select>
    </label>
  );
}
