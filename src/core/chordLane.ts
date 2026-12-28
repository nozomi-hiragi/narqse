// コードの段。音はメロディと同じ音色と音量で鳴るが、メロディの音符とは別に持つ。
import { notesOverlap, type ChordBlock, type Note, type Pattern } from "./song";

/** コードを、鳴らす音符にする。 */
const chordNotes = (chords: readonly ChordBlock[]): Note[] =>
  chords.flatMap(({ pitches, start, length }) => pitches.map((pitch) => ({ pitch, start, length })));

/** メロディの音色で鳴らす音符ぜんぶ。同じ高さで重なる所は、メロディの音符だけを鳴らす。 */
export function soundingMelody({ melody, chords }: Pick<Pattern, "melody" | "chords">): readonly Note[] {
  if (chords.length === 0) return melody;
  return [...melody, ...chordNotes(chords).filter((note) => !melody.some((other) => notesOverlap(note, other)))];
}

/** 頭から to ステップまでに収める。 */
export function cutChords(chords: readonly ChordBlock[], to: number): ChordBlock[] {
  return chords
    .filter((chord) => chord.start < to)
    .map((chord) => ({ ...chord, length: Math.min(chord.length, to - chord.start) }));
}
