import { useEffect, useRef, useState } from "react";
import { namedChords } from "../core/chordLane";
import { songSteps, STEPS_PER_BAR, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { Fold, useLabelWidth } from "./Fold";
import { columns, Playhead, Ruler, sheetStyle, useSyncedScroll, VolumeSlider } from "./grid";
import { KeyRow } from "./KeyRow";
import { ProgressionDialog } from "./ProgressionDialog";
import "./chord-lane.css";

/** 鳴っているコードに印を付ける。描き直さずに、属性だけを変える。 */
function usePlayingChip(engine: Engine, playing: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const mark = (step: number | null) => {
      for (const chip of ref.current?.querySelectorAll<HTMLElement>("[data-start]") ?? []) {
        const at = (step ?? -1) - Number(chip.dataset.start);
        chip.toggleAttribute("data-now", at >= 0 && at < Number(chip.dataset.length));
      }
    };
    const tick = () => {
      mark(engine.currentStep());
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      mark(null);
    };
  }, [engine, playing]);
  return ref;
}

/** コードの段。キーを決め、コード進行を選んで入れる。メロディとは別に鳴る。 */
export function ChordLane({ song, open, engine, playing, act }: {
  song: Song;
  open: boolean;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const scrollRef = useSyncedScroll();
  const lane = usePlayingChip(engine, playing);
  const [choosing, setChoosing] = useState(false);
  const chords = namedChords(song);
  const choose = () => setChoosing(true);
  useLabelWidth(scrollRef, open, "コード");
  const emptyBars = Array.from({ length: song.bars }, (_, bar) => bar * STEPS_PER_BAR).filter(
    (from) => !chords.some(({ start, length }) => start < from + STEPS_PER_BAR && from < start + length),
  );

  return (
    <>
      <Fold
        section="chords"
        open={open}
        title="コード"
        className="chords"
        volume={<VolumeSlider label="コードの音量" target="chords" value={song.volumes.chords} act={act} />}
        tools={<>
          <button type="button" aria-haspopup="dialog" data-hint="名前のあるコード進行を、聴きながら選べます。" onClick={choose}>
            {chords.length > 0 ? "進行を変える" : "進行を選ぶ"}
          </button>
          {chords.length > 0 && (
            <button
              type="button"
              onClick={(event) => {
                if (event.detail !== 0) event.currentTarget.blur();
                void act("clear_chords");
              }}
            >
              コードを消す
            </button>
          )}
        </>}
      >
        <div className="scroll" ref={scrollRef}>
          <div className="sheet" style={sheetStyle(steps)}>
            <Ruler steps={steps} />
            <div className="body">
              <KeyRow keys={song.keys} steps={steps} act={act} />
              <div className="row">
                <div className="label"><span>コード</span></div>
                <div className="cells" ref={lane} style={columns(steps)}>
                  {chords.map(({ name, start, length }) => (
                    <button
                      key={start}
                      type="button"
                      className="chord-chip"
                      data-start={start}
                      data-length={length}
                      style={{ gridColumn: `${start + 1} / span ${length}` }}
                      title={name}
                      aria-label={`${name}、進行を変える`}
                      aria-haspopup="dialog"
                      onClick={choose}
                    >
                      {name}
                    </button>
                  ))}
                  {emptyBars.map((from) => (
                    <button
                      key={`empty:${from}`}
                      type="button"
                      className="chord-empty"
                      style={{ gridColumn: `${from + 1} / span ${STEPS_PER_BAR}` }}
                      aria-label={`${from / STEPS_PER_BAR + 1}小節目、コード進行を選ぶ`}
                      aria-haspopup="dialog"
                      onClick={choose}
                    >
                      ＋ コード進行
                    </button>
                  ))}
                </div>
              </div>
              <Playhead engine={engine} playing={playing} steps={steps} />
            </div>
          </div>
        </div>
      </Fold>
      {choosing && (
        <ProgressionDialog song={song} engine={engine} act={act} onMessage={() => {}} onClose={() => setChoosing(false)} />
      )}
    </>
  );
}
