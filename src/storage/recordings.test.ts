import { describe, expect, it } from "vitest";
import { EXAMPLE_SONG } from "../core/song";
import { cleanupRecordings, createRecordingLibrary, type RecordedAudio, type RecordingStore } from "./recordings";

const audio: RecordedAudio = { sampleRate: 8000, samples: new Float32Array(8) };

function memoryStore(ids: string[] = []) {
  const data = new Map(ids.map((id) => [id, audio]));
  const store: RecordingStore = {
    get: async (id) => data.get(id),
    put: async (id, value) => void data.set(id, value),
    keys: async () => [...data.keys()],
    delete: async (id) => void data.delete(id),
  };
  return { store, data };
}

describe("録音の保存", () => {
  const withRecording = (id: string) => ({ ...EXAMPLE_SONG, recording: { id, durationSec: 4, tempo: 120 } });
  const keys = (data: Record<string, string>) => ({
    length: Object.keys(data).length,
    key: (i: number) => Object.keys(data)[i] ?? null,
    getItem: (key: string) => data[key] ?? null,
  });

  it("掃除は、別の曲や退避した曲の音を消さない", async () => {
    const { store, data } = memoryStore(["now", "old", "first", "other", "broken"]);
    const storage = keys({
      "narqse:song": JSON.stringify(withRecording("first")),
      "narqse:songs:abc": JSON.stringify(withRecording("other")),
      "narqse:song:broken": '{"recording":{"id":"broken"',
    });
    await cleanupRecordings(createRecordingLibrary(store), withRecording("now"), storage);
    expect([...data.keys()]).toEqual(["now", "first", "other", "broken"]);
  });

  it("保存してある曲が読めないときは、何も消さない", async () => {
    const { store, data } = memoryStore(["a", "b"]);
    const library = createRecordingLibrary(store);
    await cleanupRecordings(library, EXAMPLE_SONG, null);
    await cleanupRecordings(library, EXAMPLE_SONG, {
      length: 1,
      key: () => {
        throw new Error("SecurityError");
      },
      getItem: () => null,
    });
    expect([...data.keys()]).toEqual(["a", "b"]);
  });

  it("見つからない音は missing になる", async () => {
    const library = createRecordingLibrary(memoryStore(["a"]).store);
    expect(library.status("a")).toBe("loading");
    await library.load("a");
    await library.load("b");
    expect([library.status("a"), library.status("b")]).toEqual(["ready", "missing"]);
    expect(library.peek("a")).toBe(audio);
  });
});
