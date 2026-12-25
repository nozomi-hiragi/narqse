import { DRUM_SOUNDS, songSteps, type DrumSound, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { Playhead, Ruler, VolumeSlider, cellClass, columns, stepName, useRovingGrid } from "./grid";

const DRUM_NAMES: Record<DrumSound, string> = {
  kick: "バスドラム",
  snare: "スネア",
  hihat: "ハイハット",
  clap: "クラップ",
};

export function DrumGrid({ song, engine, playing, act }: {
  song: Song;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const { cellProps, gridProps } = useRovingGrid(DRUM_SOUNDS.length, steps);
  const on = new Set(song.drums.map((hit) => `${hit.sound}:${hit.step}`));

  const toggle = async (sound: DrumSound, step: number) => {
    const next = !on.has(`${sound}:${step}`);
    if ((await act("set_drum", { sound, step, on: next })) && next) engine.previewDrum(sound);
  };

  return (
    <section className="panel drums" aria-labelledby="drums-title">
      <div className="panel-head">
        <h2 id="drums-title">ドラム</h2>
        <VolumeSlider label="ドラムの音量" target="drums" value={song.volumes.drums} act={act} />
        <span className="hint">マスを押すと音が付き、もう一度押すと消えます。</span>
      </div>
      <div className="scroll">
        <div className="sheet">
          <Ruler steps={steps} />
          <div className="body" role="group" aria-label="ドラムのマス目" {...gridProps}>
            {DRUM_SOUNDS.map((sound, row) => (
              <div className="row" key={sound}>
                <div className="label">{DRUM_NAMES[sound]}</div>
                <div className="cells" style={columns(steps)}>
                  {Array.from({ length: steps }, (_, step) => (
                    <button
                      key={step}
                      type="button"
                      className={cellClass(step)}
                      aria-label={`${DRUM_NAMES[sound]} ${stepName(step)}`}
                      aria-pressed={on.has(`${sound}:${step}`)}
                      onClick={() => void toggle(sound, step)}
                      {...cellProps(row, step)}
                    />
                  ))}
                </div>
              </div>
            ))}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </div>
      </div>
    </section>
  );
}
