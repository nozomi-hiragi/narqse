import { Fragment, useEffect, useRef, useState } from "react";
import { namedChords } from "../core/chordLane";
import { CHORD_TRACKS_MAX, trackIdOf, tracksOf } from "../core/chordTracks";
import { songSteps, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { ChordNotes } from "./ChordNotes";
import { ChordTrackRow } from "./ChordTrackRow";
import { Fold, useLabelWidth } from "./Fold";
import { Playhead, Ruler, sheetStyle, useSyncedScroll, VolumeSlider } from "./grid";
import { KeyRow } from "./KeyRow";
import { ProgressionSelect } from "./ProgressionSelect";
import "./chord-lane.css";

/** 鳴っているコードに印を付ける。描き直さずに、属性だけを変える。 */
function usePlayingChip(engine: Engine, playing: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const mark = (step: number | null) => {
      for (const chip of ref.current?.querySelectorAll<HTMLElement>(".chord-chip") ?? []) {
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

/** コードの段。キーを決め、進行を選んだトラックにノートを置く。メロディとは別に鳴る。 */
export function ChordLane({ song, open, engine, playing, act }: {
  song: Song;
  open: boolean;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const scrollRef = useSyncedScroll();
  const body = usePlayingChip(engine, playing);
  const tracks = tracksOf(song);
  /** 中を開いているコード。 */
  const [opened, setOpened] = useState<{ track: number; start: number } | null>(null);
  const named = open && opened ? namedChords(song).filter((chord) => trackIdOf(chord) === opened.track) : [];
  const inside = named.find((chord) => chord.start === opened?.start);
  useLabelWidth(scrollRef, open, tracks.map(({ id, name, progression }) => `${id}:${name}:${progression.length > 0}`).join());

  return (
    <Fold
      section="chords"
      open={open}
      title="コード"
      className="chords"
      volume={<VolumeSlider label="コードの音量" target="chords" value={song.volumes.chords} act={act} />}
      tools={
        <span className="hint" title="マスを押すとノートを置き、進行のコードが前から順に付きます。右の端をドラッグすると長さが変わり、コードを押すと中の音を打ち込めます。">
          マスを押すとノート。進行の順にコードが付きます。右の端で長さ、コードを押すと中の音を打ち込めます。
        </span>
      }
    >
      <div className="scroll" ref={scrollRef}>
        <div className="sheet" style={sheetStyle(steps)}>
          <Ruler steps={steps} engine={engine} playing={playing} />
          <div className="body" ref={body}>
            <KeyRow keys={song.keys} steps={steps} act={act} open={open} scrollRef={scrollRef} />
            {tracks.map((track) => (
              <Fragment key={track.id}>
                <ChordTrackRow
                  song={song}
                  track={track}
                  removable={tracks.length > 1 || track.progression.length > 0}
                  engine={engine}
                  act={act}
                  scrollRef={scrollRef}
                  opened={inside && opened?.track === track.id ? opened.start : null}
                  setOpened={(start) => setOpened(start === null ? null : { track: track.id, start })}
                />
                {inside && opened?.track === track.id && (
                  <ChordNotes
                    song={song}
                    track={track}
                    chords={named}
                    chord={inside}
                    focus={(start) => setOpened({ track: track.id, start })}
                    engine={engine}
                    act={act}
                    scrollRef={scrollRef}
                    close={() => setOpened(null)}
                  />
                )}
              </Fragment>
            ))}
            <Playhead engine={engine} playing={playing} steps={steps} />
          </div>
        </div>
      </div>
      <div className="fold-foot">
        {tracks.some(({ progression }) => progression.length > 0) && tracks.length < CHORD_TRACKS_MAX && (
          <ProgressionSelect song={song} track={null} act={act} label="トラックを追加" className="drum-add" empty="＋ トラックを追加" />
        )}
      </div>
    </Fold>
  );
}
