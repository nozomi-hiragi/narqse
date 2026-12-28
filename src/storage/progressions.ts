import { z } from "zod";
import { barsSchema, chordBeatSchema, chordHitsSchema, chordStyleSchema, chordLinkSchema, lengthSchema, STEPS_PER_BAR, stepSchema, trackChordSchema } from "../core/song";
import { defaultStorage, type SongStorage } from "./autosave";
import { createStore } from "./keymap";

export const PROGRESSIONS_KEY = "narqse:chord-progressions";
/** 覚えておく進行の数。 */
export const PROGRESSIONS_MAX = 50;

/** 進行と、ノートの置き方。どちらもキーの中の番号で覚えるので、どのキーの曲でも使える。 */
export const ownProgressionSchema = z
  .strictObject({
    name: z.string().min(1).max(30),
    progression: z.array(trackChordSchema).min(1).max(64),
    bars: z.union([z.literal(1), barsSchema]),
    notes: z.array(z.strictObject({ start: stepSchema, length: lengthSchema, style: chordStyleSchema.optional(), beat: chordBeatSchema.optional(), hits: chordHitsSchema.optional(), link: chordLinkSchema.optional() })).min(1),
  })
  .refine(({ bars, notes }) => notes.every(({ start, length }) => start + length <= bars * STEPS_PER_BAR));
export type SavedProgression = Readonly<z.infer<typeof ownProgressionSchema>>;

/** 自分で保存したコード進行。 */
export function createProgressionStore(storage: SongStorage | null = defaultStorage()) {
  // 1つが壊れていても、ほかの進行は残す
  const schema = z.array(ownProgressionSchema.nullable().catch(null));
  return createStore<readonly SavedProgression[]>(storage, PROGRESSIONS_KEY, [], (value) =>
    schema.safeParse(value).data?.filter((each) => each !== null),
  );
}

/** 「マイ進行 1」から順に、使っていない名前。 */
export function nextProgressionName(saved: readonly SavedProgression[]): string {
  const used = new Set(saved.map(({ name }) => name));
  let n = 1;
  while (used.has(`マイ進行 ${n}`)) n++;
  return `マイ進行 ${n}`;
}
