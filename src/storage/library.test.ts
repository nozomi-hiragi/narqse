import { describe, expect, it, vi } from "vitest";
import { createHistory } from "../core/history";
import { EXAMPLE_SONG, type Song } from "../core/song";
import { BROKEN_KEY, SAVE_KEY } from "./autosave";
import { FIRST_ID, openSongLibrary, type LibraryStorage } from "./library";
import { cleanupRecordings, createRecordingLibrary, type RecordedAudio } from "./recordings";
import { MAX_FILE_BYTES, readSongFile, writeSongFile } from "./songfile";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const limit = { full: false };
  const storage: LibraryStorage = {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (limit.full) throw new Error("QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
  };
  return { storage, data, limit };
}

function memoryRecordings() {
  const data = new Map<string, RecordedAudio>();
  const library = createRecordingLibrary({
    get: async (id) => data.get(id),
    put: async (id, audio) => void data.set(id, audio),
    keys: async () => [...data.keys()],
    delete: async (id) => void data.delete(id),
  });
  return { library, data };
}

function setup(storage: LibraryStorage, recordings = memoryRecordings()) {
  const opened = openSongLibrary(storage, null);
  const history = createHistory(opened.song);
  const beforeSwitch = vi.fn();
  const songs = opened.connect({ history, recordings: recordings.library, beforeSwitch });
  const setTempo = (tempo: number) => history.update((song) => ({ ...song, tempo }));
  const idOf = (name: string) => songs.list().find((entry) => entry.name === name)!.id;
  return { songs, history, beforeSwitch, setTempo, idOf, recordings };
}

const saved: Song = { ...EXAMPLE_SONG, tempo: 150 };
const audio: RecordedAudio = { sampleRate: 8000, samples: new Float32Array([0, 0.5, -0.5, 1]) };
const recorded: Song = { ...saved, recording: { id: "voice", durationSec: 1, tempo: 150 } };
const fileOf = (text: string) => ({ size: text.length, text: async () => text });

describe("曲の一覧", () => {
  it("今まで保存していた曲は、そのまま1曲目になる", () => {
    const raw = JSON.stringify(saved);
    const { storage, data } = memoryStorage({ [SAVE_KEY]: raw });
    const { songs, history } = setup(storage);
    expect(history.getSong()).toEqual(saved);
    expect(songs.list()).toEqual([{ id: FIRST_ID, name: "曲1", current: true, broken: false }]);
    expect(data.get(SAVE_KEY)).toBe(raw);
  });

  it("新しい曲を作っても1曲目は残り、切り替えると履歴は混ざらない", () => {
    const { storage, data } = memoryStorage();
    const { songs, history, setTempo, idOf, beforeSwitch } = setup(storage);
    songs.create();
    expect(beforeSwitch).toHaveBeenCalled();
    expect(JSON.parse(data.get(SAVE_KEY)!)).toEqual(EXAMPLE_SONG);
    expect(history.getSong().melody).toEqual([]);
    setTempo(90);
    songs.open(idOf("曲1"));
    expect(history.getSong()).toEqual(EXAMPLE_SONG);
    expect([history.canUndo(), history.undo()]).toEqual([false, false]);
    songs.open(idOf("曲2"));
    expect(history.getSong().tempo).toBe(90);
  });

  it("複製と名前の変更ができ、開き直しても同じ曲が開く", () => {
    const { storage } = memoryStorage({ [SAVE_KEY]: JSON.stringify(saved) });
    const { songs, idOf } = setup(storage);
    songs.rename(FIRST_ID, "  朝の歌  ");
    songs.duplicate(FIRST_ID);
    expect(songs.getState().name).toBe("朝の歌 のコピー");
    songs.open(idOf("朝の歌"));
    songs.rename(idOf("朝の歌 のコピー"), "夜の歌");
    const again = setup(storage);
    expect(again.songs.getState().name).toBe("朝の歌");
    expect(again.songs.list().map((entry) => entry.name)).toEqual(["朝の歌", "夜の歌"]);
  });

  it("開いている曲を削除すると別の曲が開き、最後の1曲なら空の曲になる", () => {
    const { storage, data } = memoryStorage({ [SAVE_KEY]: JSON.stringify(saved) });
    const { songs, history } = setup(storage);
    songs.create();
    songs.remove(songs.getState().id);
    expect(history.getSong()).toEqual(saved);
    songs.remove(FIRST_ID);
    expect(data.has(SAVE_KEY)).toBe(false);
    expect(history.getSong().drums).toEqual([]);
    expect(songs.list()).toHaveLength(1);
  });

  it("壊れた曲は消さずに残し、上書きもしない", () => {
    const { storage, data } = memoryStorage({ [SAVE_KEY]: "{壊れ" });
    const { songs, setTempo } = setup(storage);
    setTempo(100);
    songs.flush();
    expect(data.get(SAVE_KEY)).toBe("{壊れ");
    expect(data.get(BROKEN_KEY)).toBe("{壊れ");
    expect(songs.getState().notice).not.toBeNull();
    expect(songs.list().filter((entry) => entry.broken)).toHaveLength(1);
  });

  it("保存できないときは切り替えず、今の内容を手元に残す", () => {
    const { storage, limit } = memoryStorage({ [SAVE_KEY]: JSON.stringify(saved) });
    const { songs, history, setTempo, idOf } = setup(storage);
    songs.create();
    songs.open(idOf("曲1"));
    limit.full = true;
    setTempo(77);
    expect(() => songs.open(idOf("曲2"))).toThrow("保存できない");
    expect(() => songs.create()).toThrow("保存できない");
    expect(history.getSong().tempo).toBe(77);
    expect(history.canUndo()).toBe(true);
  });
});

describe("複数のタブ", () => {
  it("同じ曲を両方で変えても、どちらの内容も残る", () => {
    const { storage, data } = memoryStorage({ [SAVE_KEY]: JSON.stringify(saved) });
    const a = setup(storage);
    const b = setup(storage);
    a.setTempo(60);
    a.songs.flush();
    b.setTempo(200);
    b.songs.flush();
    expect(JSON.parse(data.get(SAVE_KEY)!).tempo).toBe(60);
    expect(b.songs.getState().name).toBe("曲1（別のタブ）");
    expect(b.songs.getState().notice).toContain("別のタブ");
    const copy = storage.getItem(`narqse:songs:${b.songs.getState().id}`)!;
    expect(JSON.parse(copy).tempo).toBe(200);
  });

  it("別のタブで増やした曲は、もう片方の保存で消えない。消された曲を編集すると別の曲になる", () => {
    const { storage } = memoryStorage({ [SAVE_KEY]: JSON.stringify(saved) });
    const a = setup(storage);
    const b = setup(storage);
    a.songs.create();
    b.setTempo(61);
    b.songs.flush();
    expect(a.songs.list()).toHaveLength(2);
    a.songs.remove(FIRST_ID);
    b.setTempo(62);
    b.songs.flush();
    expect(b.songs.getState().id).not.toBe(FIRST_ID);
    expect(a.songs.list()).toHaveLength(2);
  });
});

describe("ファイル", () => {
  it("録音ごと書き出して読み込むと、今の曲を残したまま新しい曲になる", async () => {
    const { storage, data } = memoryStorage({ [SAVE_KEY]: JSON.stringify(recorded) });
    const recordings = memoryRecordings();
    await recordings.library.save("voice", audio);
    const { songs, history } = setup(storage, recordings);
    const { filename, text, warning } = await songs.exportFile(FIRST_ID);
    expect([filename, warning]).toEqual(["曲1.narqse.json", null]);

    expect(await songs.importFile(fileOf(text))).toBeNull();
    const id = history.getSong().recording!.id;
    expect(id).not.toBe("voice");
    const loaded = recordings.data.get(id)!;
    expect(loaded.sampleRate).toBe(8000);
    loaded.samples.forEach((value, i) => expect(value).toBeCloseTo(audio.samples[i]!, 3));
    expect(JSON.parse(data.get(SAVE_KEY)!)).toEqual(recorded);
    expect(songs.list()).toHaveLength(2);

    // 起動時の掃除は、開いていない曲の録音も残す
    await cleanupRecordings(recordings.library, EXAMPLE_SONG, storage);
    expect([...recordings.data.keys()].sort()).toEqual(["voice", id].sort());
  });

  it("録音の音が無いときは、録音を外して伝える", async () => {
    const { storage } = memoryStorage({ [SAVE_KEY]: JSON.stringify(recorded) });
    const { songs } = setup(storage);
    const { text, warning } = await songs.exportFile(FIRST_ID);
    expect(warning).toContain("録音");
    expect(readSongFile(text).song.recording).toBeNull();
  });

  it("壊れたファイルや大きすぎるファイルは断り、何も変えない", async () => {
    const { storage, data } = memoryStorage({ [SAVE_KEY]: JSON.stringify(saved) });
    const { songs, history } = setup(storage);
    const good = writeSongFile({ name: "a", song: saved });
    for (const text of ["{壊れ", JSON.stringify(saved), good.replace('"tempo":150', '"tempo":999')]) {
      await expect(songs.importFile(fileOf(text))).rejects.toThrow("ファイル");
    }
    await expect(songs.importFile({ size: MAX_FILE_BYTES + 1, text: async () => good })).rejects.toThrow("大きすぎる");
    expect(history.getSong()).toEqual(saved);
    expect(data.size).toBe(1);
  });
});
