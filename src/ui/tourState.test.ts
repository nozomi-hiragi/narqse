import { describe, expect, it } from "vitest";
import { SAVE_KEY, type SongStorage } from "../storage/autosave";
import { markTourSeen, shouldShowTour } from "./tourState";

function memory(initial: Record<string, string> = {}): SongStorage {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

describe("初めての人向けの案内", () => {
  it("初めてなら出し、閉じたら出さない", () => {
    const storage = memory();
    expect(shouldShowTour(storage)).toBe(true);
    markTourSeen(storage);
    expect(shouldShowTour(storage)).toBe(false);
  });

  it("保存した曲がある人や、保存が使えないときは出さない", () => {
    expect(shouldShowTour(memory({ [SAVE_KEY]: "{}" }))).toBe(false);
    expect(shouldShowTour(memory({ "narqse:current": "x" }))).toBe(false);
    expect(shouldShowTour(null)).toBe(false);
  });
});
