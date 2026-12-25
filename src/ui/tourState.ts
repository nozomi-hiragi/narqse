import { defaultStorage, SAVE_KEY, type SongStorage } from "../storage/autosave";
import { CURRENT_KEY } from "../storage/library";

export const TOUR_KEY = "narqse:tour";

/** 保存した曲がなく、案内を閉じたこともない人にだけ出す。 */
export function shouldShowTour(storage: SongStorage | null = defaultStorage()): boolean {
  // 保存が使えないと「閉じた」を覚えられないので、出さない
  if (!storage) return false;
  try {
    // 最初の曲だけを消した人は、SAVE_KEYがなくても、ほかの曲を持っている
    return [SAVE_KEY, CURRENT_KEY, TOUR_KEY].every((key) => storage.getItem(key) === null);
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
