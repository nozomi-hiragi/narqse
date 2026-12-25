import type { Song } from "./song";
import type { History } from "./types";

const LIMIT = 100;
const MERGE_WINDOW_MS = 1000;

// 曲はキーと配列の順がそろっているので、文字列の比較で足りる
const same = (a: Song, b: Song): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createHistory(initial: Song, now: () => number = Date.now): History {
  const past: Song[] = [];
  let future: Song[] = [];
  let present = initial;
  let last: { key: string; time: number } | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  return {
    getSong: () => present,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    update(change, mergeKey) {
      const next = change(present);
      if (same(present, next)) return;
      const time = now();
      const merge = mergeKey !== undefined && last?.key === mergeKey && time - last.time <= MERGE_WINDOW_MS;
      if (!merge) {
        past.push(present);
        if (past.length > LIMIT) past.shift();
      }
      present = next;
      future = [];
      last = mergeKey === undefined ? null : { key: mergeKey, time };
      // まとめた結果が元どおりなら、何も変わらない1回分を残さない
      const previous = past.at(-1);
      if (merge && previous && same(previous, next)) {
        present = past.pop()!;
        last = null;
      }
      emit();
    },
    amend(change) {
      const next = change(present);
      if (same(present, next)) return;
      present = next;
      last = null;
      emit();
    },
    undo(view) {
      const previous = past.pop();
      if (!previous) return false;
      future.push(present);
      present = view ? view(previous, present) : previous;
      last = null;
      emit();
      return true;
    },
    redo(view) {
      const next = future.pop();
      if (!next) return false;
      past.push(present);
      present = view ? view(next, present) : next;
      last = null;
      emit();
      return true;
    },
    reset(song) {
      past.length = 0;
      future = [];
      present = song;
      last = null;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
