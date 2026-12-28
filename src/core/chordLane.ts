// コードの段。コードはキーの中の番号で覚え、名前と鳴らす高さは、その場所のキーから決める。
import { chordNameByDegree, chordOfDegree, chordPitches } from "../live/chords";
import { keyAt, majorRootOf } from "./keys";
import type { ChordBlock, Note, Pattern, Pitch } from "./song";

type Lane = Pick<Pattern, "keys" | "chords">;

export interface NamedChord extends ChordBlock {
  name: string;
  pitches: readonly Pitch[];
}

/** コードに、名前と鳴らす高さを付ける。コードの途中で転調しても、鳴り始めのキーのまま。 */
export const namedChords = ({ keys, chords }: Lane): NamedChord[] =>
  chords.map((chord) => {
    const root = majorRootOf(keyAt(keys, chord.start));
    return { ...chord, name: chordNameByDegree(chord, root), pitches: chordPitches(chordOfDegree(chord, root)) };
  });

const noteCache = new WeakMap<Lane["chords"], { keys: Lane["keys"]; notes: readonly Note[] }>();

/** コードを、鳴らす音符にする。再生中に何度も呼ばれるので、変わるまで覚えておく。 */
export function chordLaneNotes(lane: Lane): readonly Note[] {
  const { keys, chords } = lane;
  const cached = noteCache.get(chords);
  if (cached?.keys === keys) return cached.notes;
  const notes = namedChords(lane).flatMap(({ pitches, start, length }) => pitches.map((pitch) => ({ pitch, start, length })));
  noteCache.set(chords, { keys, notes });
  return notes;
}

/** 頭から to ステップまでに収める。 */
export function cutChords(chords: readonly ChordBlock[], to: number): ChordBlock[] {
  return chords
    .filter((chord) => chord.start < to)
    .map((chord) => ({ ...chord, length: Math.min(chord.length, to - chord.start) }));
}
