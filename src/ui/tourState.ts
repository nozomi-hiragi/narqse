import { defaultStorage, SAVE_KEY, type SongStorage } from "../storage/autosave";

export const TOUR_KEY = "narqse:tour";

/** 保存した曲がなく、案内を閉じたこともない人にだけ出す。 */
export function shouldShowTour(storage: SongStorage | null = defaultStorage()): boolean {
  // 保存が使えないと「閉じた」を覚えられないので、出さない
  if (!storage) return false;
  try {
    return storage.getItem(SAVE_KEY) === null && storage.getItem(TOUR_KEY) === null;
  } catch {
    return false;
  }
}

export function markTourSeen(storage: SongStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(TOUR_KEY, "seen");
  } catch {
    // 覚えられなくても、今の画面では閉じられる
  }
}
