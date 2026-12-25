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
  it("掃除は今の曲と退避した曲の音だけを残す", async () => {
    const { store, data } = memoryStore(["now", "old", "broken"]);
    const song = { ...EXAMPLE_SONG, recording: { id: "now", durationSec: 4, tempo: 120 } };
    await cleanupRecordings(createRecordingLibrary(store), song, '{"recording":{"id":"broken"');
    expect([...data.keys()]).toEqual(["now", "broken"]);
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
