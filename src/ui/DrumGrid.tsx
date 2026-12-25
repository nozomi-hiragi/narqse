import { memo, useCallback } from "react";
import { DRUM_SOUNDS, songSteps, type DrumSound, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { DrumKitSelect } from "./DrumKitSelect";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";

const DRUM_NAMES: Record<DrumSound, string> = {
  kick: "バスドラム",
  snare: "スネア",
  hihat: "ハイハット",
  clap: "クラップ",
};

/** 中身が変わった行だけを描き直す。pattern は、付いているステップが"1"の文字列。 */
const DrumRow = memo(function DrumRow({ sound, row, pattern, cursorCol, onCursor, toggle }: {
  sound: DrumSound;
  row: number;
  pattern: string;
  cursorCol: number;
  onCursor(row: number, col: number): void;
  toggle(sound: DrumSound, step: number, next: boolean): void;
}) {
  return (
    <div className="row">
      <div className="label">{DRUM_NAMES[sound]}</div>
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
  const { cursorCol, onCursor, gridProps } = useRovingGrid(DRUM_SOUNDS.length, steps);
  const on = new Set(song.drums.map((hit) => `${hit.sound}:${hit.step}`));

  const toggle = useCallback(
    async (sound: DrumSound, step: number, next: boolean) => {
      if ((await act("set_drum", { sound, step, on: next })) && next) engine.previewDrum(sound);
    },
    [act, engine],
  );

  return (
    <section className="panel drums" aria-labelledby="drums-title">
      <div className="panel-head">
        <h2 id="drums-title">ドラム</h2>
        <DrumKitSelect song={song} engine={engine} act={act} />
        <VolumeSlider label="ドラムの音量" target="drums" value={song.volumes.drums} act={act} />
        <span className="hint" title="押すと付き、もう一度で消えます。">押すと付き、もう一度で消えます。</span>
      </div>
      <div className="scroll" ref={scrollRef}>
        <div className="sheet" style={sheetStyle(steps)}>
          <Ruler steps={steps} />
          <div className="body" role="group" aria-label="ドラムのマス目" {...gridProps}>
            {DRUM_SOUNDS.map((sound, row) => (
              <DrumRow
                key={sound}
                sound={sound}
                row={row}
                pattern={Array.from({ length: steps }, (_, step) => (on.has(`${sound}:${step}`) ? "1" : "0")).join("")}
                cursorCol={cursorCol(row)}
                onCursor={onCursor}
                toggle={toggle}
              />
            ))}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </div>
      </div>
    </section>
  );
}
