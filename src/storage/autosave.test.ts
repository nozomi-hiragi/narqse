import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, type Song } from "../core/song";
import type { History } from "../core/types";
import { BROKEN_KEY, SAVE_KEY, createAutosave, loadSong, type SongStorage } from "./autosave";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: SongStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
  };
  return { storage, data };
}

/** 保存に必要な部分だけを持つ、差し替え用の履歴。 */
function fakeHistory(song: Song) {
  let current = song;
  const listeners = new Set<() => void>();
  const history = {
    getSong: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (next: Song) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return { history: history as unknown as History, set };
}

const changed: Song = { ...EXAMPLE_SONG, tempo: 150 };

describe("loadSong", () => {
  it("保存が無ければ見本の曲を返す", () => {
    const { storage } = memoryStorage();
    expect(loadSong(storage)).toEqual(EXAMPLE_SONG);
  });

  it("正しい保存があれば、その曲を返す", () => {
    const { storage } = memoryStorage({ [SAVE_KEY]: JSON.stringify(changed) });
    expect(loadSong(storage)).toEqual(changed);
  });

  it("録音がなかった版で保存した曲は、足りない項目を補って開く", () => {
    const { recording: _, volumes, ...rest } = changed;
    const { recording: __, ...oldVolumes } = volumes;
    const raw = JSON.stringify({ ...rest, volumes: oldVolumes });
    const { storage, data } = memoryStorage({ [SAVE_KEY]: raw });
    expect(loadSong(storage)).toEqual({ ...changed, recording: null, volumes: { ...volumes, recording: 80 } });
    expect(data.has(BROKEN_KEY)).toBe(false);
  });

  it("音色の選択がなかった版の2小節の曲は、やわらかい音で開く", () => {
    const { melodySound: _, ...old } = changed;
    const { storage, data } = memoryStorage({ [SAVE_KEY]: JSON.stringify(old) });
    expect(loadSong(storage)).toEqual({ ...changed, bars: 2, melodySound: "soft" });
    expect(data.has(BROKEN_KEY)).toBe(false);
  });

  it("長い曲も、そのまま開く", () => {
    const long: Song = { ...changed, bars: 8, melodySound: "organ", drums: [{ sound: "kick", step: 127 }] };
    const { storage } = memoryStorage({ [SAVE_KEY]: JSON.stringify(long) });
    expect(loadSong(storage)).toEqual(long);
  });

  it("JSONとして読めないデータは見本で始め、元の文字列を別キーに残す", () => {
    const { storage, data } = memoryStorage({ [SAVE_KEY]: "{壊れ" });
    expect(loadSong(storage)).toEqual(EXAMPLE_SONG);
    expect(data.get(BROKEN_KEY)).toBe("{壊れ");
    expect(data.get(SAVE_KEY)).toBe("{壊れ");
  });

  it("検証に通らないデータ（テンポが範囲外）も見本で始める", () => {
    const raw = JSON.stringify({ ...changed, tempo: 999 });
    const { storage, data } = memoryStorage({ [SAVE_KEY]: raw });
    expect(loadSong(storage)).toEqual(EXAMPLE_SONG);
    expect(data.get(BROKEN_KEY)).toBe(raw);
  });

  it("保存先の読み出し自体が例外を投げても、見本で開く", () => {
    const storage: SongStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {},
    };
    expect(loadSong(storage)).toEqual(EXAMPLE_SONG);
  });

  it("保存先が無い環境でも、見本で開く", () => {
    expect(loadSong(null)).toEqual(EXAMPLE_SONG);
  });
});

describe("createAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("最初は保存ずみ", () => {
    const { history } = fakeHistory(EXAMPLE_SONG);
    const { storage } = memoryStorage();
    expect(createAutosave(history, storage).getStatus()).toBe("saved");
  });

  it("変更から約300ms後にまとめて書き、保存中から保存ずみへ変わる", () => {
    const { history, set } = fakeHistory(EXAMPLE_SONG);
    const { storage, data } = memoryStorage();
    const autosave = createAutosave(history, storage);
    const seen: string[] = [];
    autosave.subscribe(() => seen.push(autosave.getStatus()));

    set(changed);
    expect(autosave.getStatus()).toBe("saving");
    vi.advanceTimersByTime(299);
    expect(data.has(SAVE_KEY)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(JSON.parse(data.get(SAVE_KEY) ?? "null")).toEqual(changed);
    expect(autosave.getStatus()).toBe("saved");
    expect(seen).toEqual(["saving", "saved"]);
  });

  it("続けて変更しても、最後から300ms後に1回だけ書く", () => {
    const { history, set } = fakeHistory(EXAMPLE_SONG);
    const { storage } = memoryStorage();
    createAutosave(history, storage);

    set({ ...changed, tempo: 120 });
    vi.advanceTimersByTime(100);
    set({ ...changed, tempo: 130 });
    vi.advanceTimersByTime(100);
    set({ ...changed, tempo: 140 });
    vi.advanceTimersByTime(299);
    expect(storage.setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(vi.mocked(storage.setItem).mock.calls[0]![1]).tempo).toBe(140);
  });

  it("flushは待っている分を今すぐ書き、予約を取り消す", () => {
    const { history, set } = fakeHistory(EXAMPLE_SONG);
    const { storage } = memoryStorage();
    const autosave = createAutosave(history, storage);

    set(changed);
    autosave.flush();
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it("変更が無ければflushしても書かない", () => {
    const { history } = fakeHistory(EXAMPLE_SONG);
    const { storage } = memoryStorage();
    const autosave = createAutosave(history, storage);
    autosave.flush();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(autosave.getStatus()).toBe("saved");
  });

  it("書き込みに失敗したら失敗の状態になり、次の変更で再び書く", () => {
    const { history, set } = fakeHistory(EXAMPLE_SONG);
    const { storage, data } = memoryStorage();
    const setItem = vi.mocked(storage.setItem);
    setItem.mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    const autosave = createAutosave(history, storage);

    set(changed);
    vi.advanceTimersByTime(300);
    expect(autosave.getStatus()).toBe("failed");

    set({ ...changed, tempo: 100 });
    vi.advanceTimersByTime(300);
    expect(autosave.getStatus()).toBe("saved");
    expect(JSON.parse(data.get(SAVE_KEY) ?? "null").tempo).toBe(100);
  });

  it("保存先が無い環境では、書こうとした時点で失敗になる", () => {
    const { history, set } = fakeHistory(EXAMPLE_SONG);
    const autosave = createAutosave(history, null);
    set(changed);
    autosave.flush();
    expect(autosave.getStatus()).toBe("failed");
  });
});
