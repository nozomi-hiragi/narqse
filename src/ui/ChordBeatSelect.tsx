import { useSyncExternalStore } from "react";
import { hitsOf, type NamedChord } from "../core/chordLane";
import { CHORD_STYLE_NAMES, CHORD_STYLES, type ChordTrack } from "../core/song";
import { CHORD_BEATS_MAX, createChordBeatStore, nextChordBeatName } from "../storage/chordBeats";
import type { Act } from "./App";

const beatStore = createChordBeatStore();

/** 刻みを選ぶ。chord を渡すとそのコードだけ、渡さなければトラックのコード全部を変える。打ち込んだ刻みの保存もここでする。 */
export function ChordBeatSelect({ track, chords, chord, opened, act, label }: {
  track: ChordTrack;
  chords: readonly NamedChord[];
  chord?: NamedChord;
  /** 開いているコードの頭。トラックで保存するときは、このコードの刻みを先に使う。 */
  opened?: number | null;
  act: Act;
  label: string;
}) {
  const saved = useSyncExternalStore(beatStore.subscribe, beatStore.get);
  const edited = (chord ? [chord] : chords).filter(({ hits }) => hits);
  const source = edited.find(({ start }) => start === opened) ?? edited[0];
  const follows = chord && !chord.style && !chord.beat;
  const mixed = !chord && chords.some(({ hits, style, beat }) => hits || style || beat);
  const { style = "hold", beat } = chord ?? track;
  const mine = saved.find(({ name }) => name === beat?.name);
  const shown = source || mixed ? "" : follows ? "track" : beat ? (mine ? `mine:${mine.name}` : "") : `preset:${style}`;
  const removable = shown.startsWith("mine:") ? mine : undefined;
  const set = (to: object, start = chord?.start) => act("set_chord_style", { track: track.id, ...(start !== undefined && { start }), ...to });

  const choose = async (value: string) => {
    if (value === "save" && source) {
      const hits = hitsOf(source, track).filter(({ start }) => start < source.length);
      const own = { name: nextChordBeatName(saved), length: source.length, hits: [...hits] };
      beatStore.set([...saved, own]);
      // 鳴り方は同じまま、保存した名前で出す
      await set({ own }, source.start);
      return;
    }
    if (value === "remove") {
      beatStore.set(saved.filter(({ name }) => name !== removable?.name));
      return;
    }
    if (value === "track") {
      await set({});
      return;
    }
    const preset = CHORD_STYLES.find((each) => value === `preset:${each}`);
    const own = saved.find(({ name }) => value === `mine:${name}`);
    if (preset) await set({ style: preset });
    else if (own) await set({ own });
  };

  return (
    <select
      className="chord-style"
      aria-label={label}
      title={chord ? "このコードだけの刻みを選びます。" : "刻み。選ぶと、このトラックのコード全部がその刻みになります。"}
      value={shown}
      onChange={(event) => void choose(event.target.value)}
    >
      {shown === "" && <option value="">{mixed ? "コードごと" : "いまの刻み"}</option>}
      {chord && <option value="track">トラックと同じ</option>}
      <optgroup label="プリセット">
        {CHORD_STYLES.map((style) => <option key={style} value={`preset:${style}`}>{CHORD_STYLE_NAMES[style]}</option>)}
      </optgroup>
      <optgroup label="保存した刻み">
        {saved.map(({ name }) => <option key={name} value={`mine:${name}`}>{name}</option>)}
        {saved.length === 0 && <option disabled>まだありません</option>}
      </optgroup>
      <option value="save" disabled={!source || saved.length >= CHORD_BEATS_MAX}>＋ {source ? `${source.name}の刻みを保存` : "打ち込んだ刻みを保存"}</option>
      {removable && <option value="remove">「{removable.name}」を保存から消す</option>}
    </select>
  );
}
