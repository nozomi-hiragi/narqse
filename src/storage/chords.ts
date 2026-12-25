import { z } from "zod";
import { pitchSchema } from "../core/song";
import { CHORD_NAME_MAX, CHORD_TYPES, FREE_CHORD_MAX, type ChordBook } from "../live/chords";
import { MY_CHORDS } from "../live/playKind";
import { defaultStorage, type SongStorage } from "./autosave";
import { createStore } from "./keymap";

export const CHORDS_KEY = "narqse:chords";

const name = z.string().max(CHORD_NAME_MAX).optional();
const chordSchema = z.union([
  z.strictObject({
    root: z.int().min(0).max(11),
    type: z.enum(CHORD_TYPES),
    inversion: z.int().min(0).max(2),
    octave: z.int().min(2).max(5),
    bass: z.int().min(0).max(11).optional(),
    name,
  }),
  z.strictObject({ pitches: z.array(pitchSchema).min(1).max(FREE_CHORD_MAX), name }),
]);

/** 登録したコードと、選んでいる曲のキー。 */
export function createChordStore(storage: SongStorage | null = defaultStorage()) {
  const initial: ChordBook = { key: { root: 0, minor: false, sevenths: false }, mine: Array.from({ length: MY_CHORDS }, () => null) };
  // 1か所が壊れていても、ほかの登録は残す
  const schema = z.object({
    key: z.object({ root: z.int().min(0).max(11), minor: z.boolean(), sevenths: z.boolean() }).catch(initial.key),
    mine: z.array(chordSchema.nullable().catch(null)).catch([]),
  });
  return createStore<ChordBook>(storage, CHORDS_KEY, initial, (value) => {
    const book = schema.safeParse(value).data;
    return book && { key: book.key, mine: initial.mine.map((_, index) => book.mine[index] ?? null) };
  });
}
