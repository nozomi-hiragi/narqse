import { useEffect, useRef } from "react";
import { PITCHES, pitchMidi, pitchName, solfege, STEPS_PER_BAR, type Note } from "../core/song";
import { barName, inBar, usePhase } from "./phase";
import type { Candidate } from "../hum/model";

const LOWEST = pitchMidi(PITCHES[0]!);
/** 音が少なくても、これだけの行は出す。 */
const MIN_ROWS = 10;

/** 候補の小さなピアノロール。今ある音符は薄く出す。 */
export function HumRoll({ candidates, existing, totalSteps, selected, onSelect }: {
  candidates: readonly Candidate[];
  existing: readonly Note[];
  totalSteps: number;
  selected: number | null;
  onSelect(candidate: Candidate): void;
}) {
  const phase = usePhase();
  const rollRef = useRef<HTMLDivElement>(null);
  const numbers = candidates.map((note) => pitchMidi(note.pitch));
  const min = numbers.length ? Math.min(...numbers) : 60;
  const max = numbers.length ? Math.max(...numbers) : 72;
  const extra = Math.max(1, Math.ceil((MIN_ROWS - (max - min + 1)) / 2));
  const high = max + extra;
  const rows = high - (min - extra) + 1;
  const style = (note: Note) => ({
    gridRow: high - pitchMidi(note.pitch) + 1,
    gridColumn: `${note.start + 1} / span ${note.length}`,
  });
  const inRange = (note: Note) => pitchMidi(note.pitch) <= high && pitchMidi(note.pitch) > high - rows;

  // 最初は、音符のある高さの真ん中を出す
  useEffect(() => {
    const roll = rollRef.current!;
    roll.scrollTop = (roll.scrollHeight - roll.clientHeight) / 2;
  }, []);

  return (
    <div ref={rollRef} className="hum-roll">
      <div className="hum-labels" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => {
          const pitch = PITCHES[high - i - LOWEST];
          return <span key={i}>{pitch && `${solfege(pitch)}${pitch.startsWith("C") && !pitch.includes("#") ? pitch.at(-1) : ""}`}</span>;
        })}
      </div>
      <div
        className="hum-cells"
        style={{
          gridTemplateColumns: `repeat(${totalSteps}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, var(--row))`,
          minWidth: `calc(${totalSteps} * 12px)`,
          // 小節の線
          backgroundSize: `${(STEPS_PER_BAR / totalSteps) * 100}% 100%`,
          // 背景の位置の％は、余った幅に対する割合
          backgroundPositionX: totalSteps === STEPS_PER_BAR ? 0 : `${(-inBar(0, phase) / (totalSteps - STEPS_PER_BAR)) * 100}%`,
        }}
      >
        {existing.filter(inRange).map((note) => (
          <i key={`${note.pitch}:${note.start}`} style={style(note)} />
        ))}
        {candidates.map((note) => (
          <button
            key={note.id}
            type="button"
            style={style(note)}
            aria-pressed={selected === note.id}
            aria-label={`${pitchName(note.pitch)} ${barName(note.start, phase)}`}
            onClick={() => onSelect(note)}
          />
        ))}
      </div>
    </div>
  );
}
