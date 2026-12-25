// 録音の音の本体。曲には id だけを持ち、音は IndexedDB に置く。
import type { Song } from "../core/song";

/** モノラルの生の音。 */
export interface RecordedAudio {
  readonly sampleRate: number;
  readonly samples: Float32Array<ArrayBuffer>;
}

/** 保存先。テストでは差し替える。 */
export interface RecordingStore {
  get(id: string): Promise<RecordedAudio | undefined>;
  put(id: string, audio: RecordedAudio): Promise<void>;
  keys(): Promise<string[]>;
  delete(id: string): Promise<void>;
}

export type RecordingStatus = "loading" | "ready" | "missing";

export interface RecordingLibrary {
  /** 読み込み済みなら返す。 */
  peek(id: string): RecordedAudio | undefined;
  status(id: string): RecordingStatus;
  load(id: string): Promise<RecordedAudio | undefined>;
  /** すぐ使えるようにしてから保存する。保存に失敗したら reject する。 */
  save(id: string, audio: RecordedAudio): Promise<void>;
  /** keep が false の音を消す。 */
  cleanup(keep: (id: string) => boolean): Promise<void>;
  subscribe(listener: () => void): () => void;
}

const DB_NAME = "narqse";
const STORE_NAME = "recordings";

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createIndexedDbStore(): RecordingStore {
  let database: Promise<IDBDatabase> | undefined;

  function open(): Promise<IDBDatabase> {
    if (database) return database;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => void request.result.createObjectStore(STORE_NAME);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    // 開けなかったときは、次の呼び出しでやり直せるようにする。
    opening.catch(() => (database = undefined));
    return (database = opening);
  }

  async function run<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const transaction = (await open()).transaction(STORE_NAME, mode);
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const [result] = await Promise.all([done(use(transaction.objectStore(STORE_NAME))), finished]);
    return result;
  }

  return {
    get: (id) => run("readonly", (store) => store.get(id) as IDBRequest<RecordedAudio | undefined>),
    put: async (id, audio) => void (await run("readwrite", (store) => store.put(audio, id))),
    keys: async () => (await run("readonly", (store) => store.getAllKeys())).map(String),
    delete: async (id) => void (await run("readwrite", (store) => store.delete(id))),
  };
}

export function createRecordingLibrary(store: RecordingStore): RecordingLibrary {
  const cache = new Map<string, RecordedAudio>();
  const loading = new Map<string, Promise<RecordedAudio | undefined>>();
  const missing = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  return {
    peek: (id) => cache.get(id),
    status: (id) => (cache.has(id) ? "ready" : missing.has(id) ? "missing" : "loading"),
    load(id) {
      const cached = cache.get(id);
      if (cached) return Promise.resolve(cached);
      let pending = loading.get(id);
      if (!pending) {
        pending = store
          .get(id)
          .catch(() => undefined)
          .then((audio) => {
            loading.delete(id);
            if (audio) {
              cache.set(id, audio);
              missing.delete(id);
            } else missing.add(id);
            emit();
            return audio;
          });
        loading.set(id, pending);
      }
      return pending;
    },
    async save(id, audio) {
      cache.set(id, audio);
      missing.delete(id);
      emit();
      await store.put(id, audio);
    },
    async cleanup(keep) {
      try {
        for (const id of await store.keys()) {
          if (!keep(id)) await store.delete(id);
        }
      } catch {
        // 掃除できなくても、使うのに支障はない。
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** 保存してある曲を調べるために使う、localStorageの読み取り部分。 */
export interface SongKeys {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

/** どれかの曲（開けずに残してある曲も含む）が id を指しているか。 */
function usedBySomeSong(storage: SongKeys, id: string): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith("narqse:") && storage.getItem(key)?.includes(id)) return true;
    }
    return false;
  } catch {
    // 調べられないときは消さない
    return true;
  }
}

/**
 * 起動時の掃除。開いている曲と、保存してある全部の曲のどれも使っていない音を消す。
 * 保存先が読めないときは、何も消さない。
 */
export function cleanupRecordings(library: RecordingLibrary, song: Song, storage: SongKeys | null): Promise<void> {
  if (!storage) return Promise.resolve();
  const current = song.recording?.id;
  return library.cleanup((id) => id === current || usedBySomeSong(storage, id));
}

export const recordingLibrary = createRecordingLibrary(createIndexedDbStore());
