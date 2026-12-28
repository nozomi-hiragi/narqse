// 複数の曲の保存。1曲を1つのキーに置き、一覧はキーを数えて作る。
// 一覧を1つのキーにまとめると、別のタブが古い一覧で上書きして曲が消えるため。
import { EXAMPLE_SONG, type Song } from "../core/song";
import type { Autosave, History } from "../core/types";
import { createAutosave, defaultStorage, loadSong, parseSong, SAVE_KEY } from "./autosave";
import type { RecordingLibrary } from "./recordings";
import { FILE_EXTENSION, MAX_FILE_BYTES, NAME_MAX, readSongFile, writeSongFile } from "./songfile";

/** 1曲目のID。中身は、曲が1つだけだった版と同じキー（narqse:song）に置いたままにする。 */
export const FIRST_ID = "first";
const DATA_PREFIX = "narqse:songs:";
const META_PREFIX = "narqse:song-meta:";
export const CURRENT_KEY = "narqse:current";

const dataKey = (id: string) => (id === FIRST_ID ? SAVE_KEY : `${DATA_PREFIX}${id}`);

/** localStorageと同じ形。テストでは差し替える。 */
export interface LibraryStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** タブごとに、開いている曲を覚えておく場所（sessionStorage）。 */
type TabStorage = Pick<LibraryStorage, "getItem" | "setItem">;

export interface SongSummary {
  id: string;
  name: string;
  current: boolean;
  /** 中身が壊れていて開けない。消さずに残してある。 */
  broken: boolean;
}

export interface LibraryState {
  readonly id: string;
  readonly name: string;
  /** 利用者に必ず知らせたいこと。 */
  readonly notice: string | null;
  /** 一覧が変わるたびに増える。 */
  readonly revision: number;
}

export interface SongLibrary extends Autosave {
  getState(): LibraryState;
  subscribeLibrary(listener: () => void): () => void;
  dismissNotice(): void;
  list(): SongSummary[];
  open(id: string): void;
  create(): void;
  duplicate(id: string): void;
  rename(id: string, name: string): void;
  remove(id: string): void;
  exportFile(id: string): Promise<{ filename: string; text: string; warning: string | null }>;
  /** 必ず新しい曲として足して開く。戻り値は注意（なければnull）。 */
  importFile(file: { size: number; text(): Promise<string> }): Promise<string | null>;
}

interface Deps {
  history: History;
  recordings: Pick<RecordingLibrary, "peek" | "load" | "save">;
  /** 曲を差し替える前に呼ぶ。今は切り替えられないときは例外を投げる。 */
  beforeSwitch(): void;
}

const SAVE_FAILED = "保存できないため、切り替えませんでした。今の曲は「書き出す」でファイルに残せます";

function tabStorage(): TabStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** 保存してある曲のIDを、作った順に返す。 */
function storedIds(storage: LibraryStorage): { id: string; createdAt: number }[] {
  const ids: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === SAVE_KEY) ids.push(FIRST_ID);
    else if (key?.startsWith(DATA_PREFIX)) ids.push(key.slice(DATA_PREFIX.length));
  }
  return ids
    .map((id) => ({ id, createdAt: readMeta(storage, id).createdAt }))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

function readMeta(storage: LibraryStorage | null, id: string): { name: string; createdAt: number } {
  const fallback = { name: id === FIRST_ID ? "曲1" : "名前のない曲", createdAt: 0 };
  try {
    const meta = JSON.parse(storage?.getItem(META_PREFIX + id) ?? "null") as Partial<typeof fallback> | null;
    return {
      name: typeof meta?.name === "string" && meta.name ? meta.name : fallback.name,
      createdAt: typeof meta?.createdAt === "number" ? meta.createdAt : 0,
    };
  } catch {
    return fallback;
  }
}

/** 起動時に開く曲を決める。壊れた曲は開かず、上書きもしない。 */
function choose(storage: LibraryStorage, tab: TabStorage | null) {
  const ids = storedIds(storage).map((entry) => entry.id);
  const wanted = tab?.getItem(CURRENT_KEY) ?? storage.getItem(CURRENT_KEY);
  const order = wanted !== null && ids.includes(wanted) ? [wanted, ...ids] : ids;
  let notice: string | null = null;
  for (const id of order) {
    const raw = storage.getItem(dataKey(id));
    const song = raw === null ? null : parseSong(raw);
    if (song) return { id, raw, song, notice };
    // 1曲だけだった版と同じように、壊れた中身は別のキーにも残す
    if (id === FIRST_ID) loadSong(storage);
    notice = "保存されていた曲の中に、開けないものがあります。消さずに残してあります。";
  }
  const id = ids.includes(FIRST_ID) ? crypto.randomUUID() : FIRST_ID;
  return { id, raw: null, song: EXAMPLE_SONG, notice };
}

export function openSongLibrary(
  requested: LibraryStorage | null = defaultStorage() as LibraryStorage | null,
  tab: TabStorage | null = tabStorage(),
) {
  let storage = requested;
  let start: ReturnType<typeof choose> = { id: FIRST_ID, raw: null, song: EXAMPLE_SONG, notice: null };
  try {
    if (storage) start = choose(storage, tab);
  } catch {
    // 読めない保存先には、書き込みもしない
    storage = null;
  }

  return {
    song: start.song,
    storage,
    connect: (deps: Deps) => connect(storage, tab, start, deps),
  };
}

function connect(
  storage: LibraryStorage | null,
  tab: TabStorage | null,
  start: ReturnType<typeof choose>,
  { history, recordings, beforeSwitch }: Deps,
): SongLibrary {
  /** このタブが最後に読み書きした中身。保存先がこれと違えば、別のタブが変えている。 */
  let lastRaw = start.raw;
  let state: LibraryState = {
    id: start.id,
    name: readMeta(storage, start.id).name,
    notice: start.notice,
    revision: 0,
  };
  const listeners = new Set<() => void>();
  const update = (change: Partial<LibraryState> = {}) => {
    state = { ...state, ...change, revision: state.revision + 1 };
    for (const listener of [...listeners]) listener();
  };

  const requireStorage = (): LibraryStorage => {
    if (!storage) throw new Error("このブラウザでは保存できないため、この操作は使えません");
    return storage;
  };

  const remember = (id: string) => {
    for (const target of [storage, tab]) {
      try {
        target?.setItem(CURRENT_KEY, id);
      } catch {
        // 覚えられなくても、次に開く曲が変わるだけ
      }
    }
  };

  /** 同じ名前の曲があれば、番号を付ける。 */
  function freeName(base: string): string {
    const used = new Set(list().map((entry) => entry.name));
    const short = base.trim().slice(0, NAME_MAX - 4) || "名前のない曲";
    let name = short;
    for (let i = 2; used.has(name); i++) name = `${short} ${i}`;
    return name;
  }

  function writeMeta(id: string, name: string, createdAt: number): void {
    requireStorage().setItem(META_PREFIX + id, JSON.stringify({ name, createdAt }));
  }

  /** 新しい曲を保存して、IDと中身を返す。途中で失敗したら何も残さない。 */
  function add(song: Song, name: string): { id: string; raw: string } {
    const target = requireStorage();
    const id = crypto.randomUUID();
    const raw = JSON.stringify(song);
    try {
      writeMeta(id, name, Date.now());
      target.setItem(dataKey(id), raw);
    } catch {
      target.removeItem(META_PREFIX + id);
      throw new Error("保存する場所が足りないため、曲を追加できませんでした。使わない曲を削除してください");
    }
    return { id, raw };
  }

  function write(song: Song): void {
    const target = requireStorage();
    const raw = JSON.stringify(song);
    const stored = target.getItem(dataKey(state.id));
    if (stored !== raw) {
      if (stored !== lastRaw) {
        // 別のタブがこの曲を変えた（消した）。上書きせず、このタブの内容は別の曲にする
        const name = freeName(`${state.name}（別のタブ）`);
        const added = add(song, name);
        const audio = song.recording && recordings.peek(song.recording.id);
        // 別のタブの掃除で消えているかもしれないので、手元の音を書き直す
        if (audio) void recordings.save(song.recording!.id, audio).catch(() => {});
        lastRaw = added.raw;
        remember(added.id);
        update({
          id: added.id,
          name,
          notice: `別のタブで「${state.name}」が変わっていたため、このタブの内容は「${name}」として保存しました。`,
        });
        return;
      }
      target.setItem(dataKey(state.id), raw);
    }
    lastRaw = raw;
  }

  const autosave = createAutosave(history, storage, write);

  /** 差し替える前に、今の曲を書き切る。できなければ差し替えない。 */
  function persist(): void {
    const target = requireStorage();
    autosave.flush();
    if (autosave.getStatus() === "failed") throw new Error(SAVE_FAILED);
    // まだ一度も保存していない曲（見本のまま）も残す
    if (lastRaw === null && target.getItem(dataKey(state.id)) === null) {
      try {
        write(history.getSong());
      } catch {
        throw new Error(SAVE_FAILED);
      }
    }
  }

  function show(id: string, raw: string, song: Song): void {
    lastRaw = raw;
    state = { ...state, id, name: readMeta(storage, id).name };
    history.reset(song);
    autosave.discard();
    remember(id);
    update();
  }

  function read(id: string): { raw: string; song: Song } {
    const raw = requireStorage().getItem(dataKey(id));
    const song = raw === null ? null : parseSong(raw);
    if (raw === null || !song) throw new Error("この曲は開けません（削除されたか、壊れています）");
    return { raw, song };
  }

  function list(): SongSummary[] {
    const ids = storage ? storedIds(storage).map((entry) => entry.id) : [];
    if (!ids.includes(state.id)) ids.push(state.id);
    return ids.map((id) => {
      const current = id === state.id;
      const raw = current ? null : (storage?.getItem(dataKey(id)) ?? null);
      return { id, name: readMeta(storage, id).name, current, broken: !current && (raw === null || !parseSong(raw)) };
    });
  }

  /** 今の曲を残してから、新しい曲を足して開く。 */
  function openNew(song: () => Song, name: string): void {
    beforeSwitch();
    persist();
    const next = song();
    const added = add(next, freeName(name));
    show(added.id, added.raw, next);
  }

  const emptySong = (): Song => ({ ...EXAMPLE_SONG, drums: {}, chords: [], melody: [], bass: [] });
  const nextName = () => {
    const used = new Set(list().map((entry) => entry.name));
    let i = 1;
    while (used.has(`曲${i}`)) i++;
    return `曲${i}`;
  };

  // 別のタブで一覧が変わったら、画面を描き直す
  if (typeof window !== "undefined") {
    window.addEventListener("storage", () => update({ name: readMeta(storage, state.id).name }));
  }

  return {
    getStatus: autosave.getStatus,
    subscribe: autosave.subscribe,
    flush: autosave.flush,
    getState: () => state,
    subscribeLibrary(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dismissNotice: () => update({ notice: null }),
    list,
    open(id) {
      if (id === state.id) return;
      read(id);
      beforeSwitch();
      persist();
      // 書き切ったあとで読み直す
      const { raw, song } = read(id);
      show(id, raw, song);
    },
    create() {
      openNew(emptySong, nextName());
    },
    duplicate(id) {
      const name = `${readMeta(storage, id).name} のコピー`;
      if (id === state.id) openNew(() => history.getSong(), name);
      else {
        const { song } = read(id);
        openNew(() => song, name);
      }
    },
    rename(id, name) {
      const trimmed = name.trim().slice(0, NAME_MAX);
      if (!trimmed) throw new Error("名前を入れてください");
      const target = requireStorage();
      const wasCurrent = id === state.id;
      // まだ保存していない曲は、一覧に残るように先に保存する
      if (wasCurrent && target.getItem(dataKey(id)) === null) persist();
      // persist で別の曲として保存し直されたら、そちらに名前を付ける
      const key = wasCurrent ? state.id : id;
      try {
        writeMeta(key, trimmed, readMeta(storage, key).createdAt);
      } catch {
        throw new Error("保存する場所が足りないため、名前を変えられませんでした");
      }
      update(key === state.id ? { name: trimmed } : {});
    },
    remove(id) {
      const target = requireStorage();
      if (id === state.id) {
        beforeSwitch();
        // 消す曲は書き切らなくてよい。次の曲を開けるようにしてから消す
        const next = list().find((entry) => entry.id !== id && !entry.broken);
        if (next) {
          const { raw, song } = read(next.id);
          show(next.id, raw, song);
        } else {
          const song = emptySong();
          const added = add(song, nextName());
          show(added.id, added.raw, song);
        }
      }
      target.removeItem(dataKey(id));
      target.removeItem(META_PREFIX + id);
      update();
    },
    async exportFile(id) {
      const name = readMeta(storage, id).name;
      const song = id === state.id ? history.getSong() : read(id).song;
      const audio = song.recording ? await recordings.load(song.recording.id) : undefined;
      return {
        filename: `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")}${FILE_EXTENSION}`,
        text: writeSongFile({ name, song, audio }),
        warning: song.recording && !audio ? "録音の音が見つからないため、録音を含めずに書き出しました。" : null,
      };
    },
    async importFile(file) {
      requireStorage();
      if (file.size > MAX_FILE_BYTES) throw new Error("ファイルが大きすぎるため、読み込めません");
      const { name, song, audio } = readSongFile(await file.text());
      let recording = song.recording;
      let warning: string | null = null;
      if (recording && audio) {
        // 手元の録音を上書きしないように、必ず新しいIDにする
        recording = { ...recording, id: crypto.randomUUID() };
        await recordings.save(recording.id, audio).catch(() => {
          throw new Error("録音を保存できないため、読み込みをやめました");
        });
      } else if (recording) {
        recording = null;
        warning = "ファイルに録音の音が入っていないため、録音なしで読み込みました。";
      }
      openNew(() => ({ ...song, recording }), name);
      return warning;
    },
  };
}
