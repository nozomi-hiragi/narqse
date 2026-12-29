import { anchorChords } from "../core/chordTracks";
import { EXAMPLE_SONG, fillMissingSongFields, songSchema, type Song } from "../core/song";
import type { Autosave, History, SaveStatus } from "../core/types";

export const SAVE_KEY = "narqse:song";
/** 壊れていた元の文字列を退避しておく場所。 */
export const BROKEN_KEY = "narqse:song:broken";
const DEBOUNCE_MS = 300;

/** localStorageと同じ読み書きの形。テストでは差し替える。 */
export interface SongStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * localStorageを返す。アクセスしただけで例外を投げる環境もあるので、失敗したら null。
 */
export function defaultStorage(): SongStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function parseSong(raw: string): Song | null {
  try {
    const result = songSchema.safeParse(fillMissingSongFields(JSON.parse(raw)));
    return result.success ? anchorChords(result.data) : null;
  } catch {
    return null;
  }
}

/** 保存された曲を読む。無い・読めない・検証に通らないときは見本の曲で始める。 */
export function loadSong(storage: SongStorage | null = defaultStorage()): Song {
  if (!storage) return EXAMPLE_SONG;

  let raw: string | null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return EXAMPLE_SONG;
  }
  if (raw === null) return EXAMPLE_SONG;

  const song = parseSong(raw);
  if (song) return song;

  // 壊れた中身は消さずに別のキーへ残す。退避できなくても画面は開く。
  try {
    storage.setItem(BROKEN_KEY, raw);
  } catch {
    // 何もしない
  }
  return EXAMPLE_SONG;
}

/**
 * 曲の変更を、まとめて localStorage へ保存する。
 * write で書き込み先を差し替えられる（失敗したら例外を投げる）。
 */
export function createAutosave(
  history: History,
  storage: SongStorage | null = defaultStorage(),
  save: (song: Song) => void = (song) => storage!.setItem(SAVE_KEY, JSON.stringify(song)),
): Autosave & { discard(): void } {
  let status: SaveStatus = "saved";
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const setStatus = (next: SaveStatus) => {
    if (status === next) return;
    status = next;
    for (const listener of [...listeners]) listener();
  };

  const cancelTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const write = () => {
    cancelTimer();
    if (!dirty) return;
    if (!storage) {
      setStatus("failed");
      return;
    }
    setStatus("saving");
    try {
      save(history.getSong());
      dirty = false;
      setStatus("saved");
    } catch {
      setStatus("failed");
    }
  };

  const schedule = () => {
    dirty = true;
    setStatus("saving");
    cancelTimer();
    timer = setTimeout(write, DEBOUNCE_MS);
  };

  history.subscribe(schedule);

  // タブを閉じる直前に、待っている分も必ず書き切る。
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => write());
  }

  return {
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    flush: write,
    /** 待っている書き込みを取りやめる。曲を差し替えた直後に使う。 */
    discard() {
      cancelTimer();
      dirty = false;
      setStatus("saved");
    },
  };
}
