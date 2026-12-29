import { useSyncExternalStore } from "react";
import type { Hit } from "../core/noteGroup";
import type { DrumHits, Note, NotePart } from "../core/song";

/** 四角で囲んだり、Shiftを押しながら押したりして選んだ音符。選べるのは1つの段の中だけ。ドラムの音も、ここで一緒に覚える。 */
interface Selection {
  part: NotePart | "drums" | null;
  keys: ReadonlySet<string>;
}
const NONE: Selection = { part: null, keys: new Set() };
let selection = NONE;
const listeners = new Set<() => void>();

export const noteKey = ({ pitch, start }: Pick<Note, "pitch" | "start">): string => `${pitch}:${start}`;

export const noteSelection = {
  get: () => selection,
  set(part: NotePart, notes: readonly Note[]) {
    noteSelection.setKeys(part, notes.map(noteKey));
  },
  setKeys(part: NotePart | "drums", keys: readonly string[]) {
    if (keys.length === 0 && selection.keys.size === 0) return;
    selection = keys.length === 0 ? NONE : { part, keys: new Set(keys) };
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** その段で選んでいる音符。消えた音符は数えない。 */
export const selectedIn = (part: NotePart, notes: readonly Note[]): Note[] =>
  selection.part === part ? notes.filter((note) => selection.keys.has(noteKey(note))) : [];

export function useSelectedNotes(part: NotePart, notes: readonly Note[]): Note[] {
  useSyncExternalStore(noteSelection.subscribe, noteSelection.get);
  return selectedIn(part, notes);
}

export const hitKey = ({ row, step }: Hit): string => `${row}:${step}`;
/** 選んでいるドラムの音。消えた音は数えない。 */
export const selectedHits = (drums: DrumHits): Hit[] =>
  selection.part === "drums"
    ? Object.entries(drums).flatMap(([row, steps]) => steps.map((step) => ({ row, step }))).filter((hit) => selection.keys.has(hitKey(hit)))
    : [];
export function useSelectedHits(drums: DrumHits): Hit[] {
  useSyncExternalStore(noteSelection.subscribe, noteSelection.get);
  return selectedHits(drums);
}
