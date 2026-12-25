import { describe, expect, it } from "vitest";
import { DRUM_SOUNDS } from "../core/song";
import { ACTIONS, DEFAULT_KEYMAP, rejectReason } from "./keymap";
import { drumOf, KEY_SETS, PLAY_KINDS } from "./playKind";

describe("弾き方ごとの番号と初期配置", () => {
  it("初期配置は、置けるキーに、その弾き方の番号だけを置く", () => {
    for (const kind of PLAY_KINDS) {
      const { sounds, actions, actionBase, defaults } = KEY_SETS[kind];
      expect(new Set([...sounds, ...actions]).size).toBe(sounds.length + actions.length);
      for (const [code, slot] of Object.entries(defaults)) {
        expect(rejectReason(code)).toBeNull();
        expect([...sounds, ...actions]).toContain(slot);
      }
      for (const slot of actions) expect(ACTIONS[slot - actionBase]).toBeDefined();
    }
  });
  it("単音はこれまでの配置のまま", () => {
    expect(KEY_SETS.note.defaults).toBe(DEFAULT_KEYMAP);
  });
  it("コードとドラムは、全部の番号にキーがある", () => {
    for (const kind of ["chord", "drum"] as const) {
      const used = new Set(Object.values(KEY_SETS[kind].defaults));
      for (const slot of KEY_SETS[kind].sounds) expect(used).toContain(slot);
    }
  });
  it("初めの4つのドラムは、両手で叩けるように2つずつ置く", () => {
    const slots = Object.values(KEY_SETS.drum.defaults);
    DRUM_SOUNDS.forEach((sound, slot) => {
      expect(drumOf(slot)).toBe(sound);
      expect(slots.filter((each) => each === slot)).toHaveLength(slot < 4 || sound === "openhat" ? 2 : 1);
    });
    expect(drumOf(DRUM_SOUNDS.length)).toBeNull();
  });
});
