// 鼻歌の候補を、曲を変えずに聴く。聴いている間だけ、再生は仮の曲を読む。
import type { Engine } from "../core/types";
import type { Song } from "../core/song";

let current: Song | null = null;
/** 聴き終わったときの後始末。聴いていなければnull。 */
let end: (() => void) | null = null;
const listeners = new Set<() => void>();

function set(song: Song | null): void {
  current = song;
  for (const listener of listeners) listener();
}

export const audition = {
  get: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** 今のパターンのくり返しで song を流す。止まったら、仮の曲と再生のしかたを戻す。 */
export function startAudition(engine: Engine, song: Song): void {
  stopAudition(engine);
  engine.stop();
  const mode = engine.playMode();
  const step = engine.startStep();
  engine.setPlayMode("pattern");
  // いつも頭から聴く。終わったら、棒を元の所に戻す
  engine.seek(0);
  set(song);
  const unsubscribe = engine.subscribe(() => {
    if (!engine.isPlaying()) end?.();
  });
  end = () => {
    end = null;
    unsubscribe();
    set(null);
    engine.setPlayMode(mode);
    engine.seek(step);
  };
  engine.play().catch(() => end?.());
}

/** 聴いている中身だけを差し替える。 */
export function updateAudition(song: Song): void {
  if (end) set(song);
}

export function stopAudition(engine: Engine): void {
  if (!end) return;
  engine.stop();
  // 音が出る前に止めると、停止の知らせが来ない
  end?.();
}
