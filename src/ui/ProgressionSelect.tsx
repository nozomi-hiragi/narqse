import { useMemo, useSyncExternalStore } from "react";
import { notesOf, onceNotes } from "../core/chordTracks";
import type { ChordTrack, Song } from "../core/song";
import { SHINKO } from "../presets/shinko";
import { createProgressionStore, nextProgressionName, PROGRESSIONS_MAX } from "../storage/progressions";
import type { Act } from "./App";

const progressionStore = createProgressionStore();

/**
 * トラックの進行を選ぶ。お手本と、自分で保存した進行が並び、今の進行の保存もここでする。
 * track がなければ、選んだ進行で新しいトラックを足す。
 */
export function ProgressionSelect({ song, track, act, label, className, empty }: {
  song: Song;
  track: ChordTrack | null;
  act: Act;
  label: string;
  className?: string;
  /** 選んでいないときに出す文字。 */
  empty: string;
}) {
  const saved = useSyncExternalStore(progressionStore.subscribe, progressionStore.get);
  const names = useMemo(() => new Set([...SHINKO, ...saved].map(({ name }) => name)), [saved]);
  const removable = saved.find(({ name }) => name === track?.name);
  const shown = track && names.has(track.name) ? `name:${track.name}` : "";

  const choose = async (value: string) => {
    if (value === "save" && track) {
      const name = nextProgressionName(saved);
      progressionStore.set([...saved, { name, progression: [...track.progression], ...onceNotes(song.bars, notesOf(song, track.id)) }]);
      await act("rename_chord_track", { track: track.id, name });
      return;
    }
    if (value === "remove") {
      progressionStore.set(saved.filter(({ name }) => name !== removable?.name));
      return;
    }
    const name = value.replace("name:", "");
    const own = saved.find((each) => each.name === name);
    const preset = SHINKO.find((each) => each.name === name);
    const to = track ? { track: track.id } : {};
    if (own) await act("set_chord_track", { ...to, own });
    else if (preset) await act("set_chord_track", { ...to, preset: preset.id });
  };

  return (
    <select className={className} aria-label={label} value={shown} onChange={(event) => void choose(event.target.value)}>
      {shown === "" && <option value="">{empty}</option>}
      <optgroup label="プリセット">
        {SHINKO.map(({ id, name }) => <option key={id} value={`name:${name}`}>{name}</option>)}
      </optgroup>
      <optgroup label="保存した進行">
        {saved.map(({ name }) => <option key={name} value={`name:${name}`}>{name}</option>)}
        {saved.length === 0 && <option disabled>まだありません</option>}
      </optgroup>
      {track && (
        <option value="save" disabled={notesOf(song, track.id).length === 0 || saved.length >= PROGRESSIONS_MAX}>＋ 今の進行を保存</option>
      )}
      {removable && <option value="remove">「{removable.name}」を保存から消す</option>}
    </select>
  );
}
