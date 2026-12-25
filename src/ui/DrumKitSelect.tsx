import { DRUM_KITS, DRUM_KIT_NAMES, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";

/** ドラムの音色の組を選ぶ。選んだら、スネアで試しに聞かせる。 */
export function DrumKitSelect({ song, engine, act }: { song: Song; engine: Engine; act: Act }) {
  const choose = async (kit: string) => {
    if (await act("set_drum_kit", { kit })) engine.previewDrum("snare");
  };

  return (
    <label className="control">
      <span>音色</span>
      <select value={song.drumKit} onChange={(event) => void choose(event.target.value)}>
        {DRUM_KITS.map((kit) => (
          <option key={kit} value={kit}>{DRUM_KIT_NAMES[kit]}</option>
        ))}
      </select>
    </label>
  );
}
