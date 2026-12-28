import { z } from "zod";
import type { Rhythm } from "../core/drumRows";
import { barsSchema, DRUM_ROWS_MAX, drumSoundSchema, STEPS_PER_BAR, stepSchema } from "../core/song";
import { defaultStorage, type SongStorage } from "./autosave";
import { createStore } from "./keymap";

export const RHYTHMS_KEY = "narqse:rhythms";
/** 覚えておくリズムの数。 */
export const RHYTHMS_MAX = 50;

export interface SavedRhythm extends Rhythm {
  name: string;
}

const rhythmSchema = z
  .object({
    name: z.string().min(1).max(30),
    bars: barsSchema,
    rows: z.array(z.object({ sound: drumSoundSchema, steps: z.array(stepSchema) })).max(DRUM_ROWS_MAX),
  })
  .refine(({ bars, rows }) => rows.every(({ steps }) => steps.every((step) => step < bars * STEPS_PER_BAR)));

/** 自分で保存したリズム。どの曲でも使える。 */
export function createRhythmStore(storage: SongStorage | null = defaultStorage()) {
  // 1つが壊れていても、ほかのリズムは残す
  const schema = z.array(rhythmSchema.nullable().catch(null));
  return createStore<readonly SavedRhythm[]>(storage, RHYTHMS_KEY, [], (value) =>
    schema.safeParse(value).data?.filter((each) => each !== null),
  );
}

/** 「マイリズム 1」から順に、使っていない名前。 */
export function nextRhythmName(saved: readonly SavedRhythm[]): string {
  const used = new Set(saved.map(({ name }) => name));
  let n = 1;
  while (used.has(`マイリズム ${n}`)) n++;
  return `マイリズム ${n}`;
}
