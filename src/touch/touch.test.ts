import { describe, expect, it } from "vitest";
import { KEY_PITCHES, PITCHES } from "../core/song";
import { PAD_KEYMAPS } from "../live/keymap";
import { gridCells, isBlackNote, keyRange, whiteCount } from "./layout";
import { lockPoint, ratioAlong, slideAmount, upDistance } from "./slide";

describe("格子の並び", () => {
  it("キー配置の「パッドの並び」と同じ", () => {
    // 下の段（Z〜）の左端がC3。段ごとのキーを左から並べたものと比べる
    const rows = [
      ["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM"],
      ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ"],
      ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU"],
    ];
    const low = PITCHES.indexOf(KEY_PITCHES[0]!);
    const { cells } = gridCells(low, 7, 3, PITCHES.length);
    expect(cells.map((row) => row.map((note) => PITCHES[note!]))).toEqual(
      [...rows].reverse().map((row) => row.map((code) => KEY_PITCHES[PAD_KEYMAPS.us[code]!])),
    );
  });

  it("はみ出さないように中へ寄せる", () => {
    expect(gridCells(-5, 5, 3, 85).start).toBe(0);
    const top = gridCells(99, 5, 3, 85);
    expect(top.start).toBe(top.max);
    expect(top.cells[0]!.at(-1)).toBe(84);
  });

  it("入りきらないマスは空ける", () => {
    const { start, cells } = gridCells(10, 6, 3, 12);
    expect(start).toBe(0);
    expect(cells[0]).toEqual([10, 11, null, null, null, null]);
  });
});

describe("鍵盤の範囲", () => {
  it("85音でC1〜C8", () => {
    expect(keyRange(0, 50, 85).notes).toHaveLength(85);
    expect(keyRange(99, 14, 85).notes.at(-1)).toBe(84);
    expect(isBlackNote(84)).toBe(false);
  });

  it("鍵の幅と上下限を選べる", () => {
    const options = { keyWidth: 40, min: 5, max: 50 };
    expect([100, 400, 4000].map((width) => whiteCount(width, options))).toEqual([5, 10, 50]);
  });
});

describe("指の上下", () => {
  const start = { x: 100, y: 100 };
  const now = { x: 130, y: 60 };

  it("回しているときは、画面の横が上下になる", () => {
    expect([upDistance("none", start, now), upDistance("right", start, now), upDistance("left", start, now)]).toEqual([40, 30, -30]);
    expect(lockPoint("none", start, now)).toEqual({ x: 130, y: 100 });
    for (const turn of ["right", "left"] as const) expect(lockPoint(turn, start, now)).toEqual({ x: 100, y: 60 });
  });

  it("最初の12pxは効かせない", () => {
    expect([0, 12, -12, 20, -30].map(slideAmount)).toEqual([0, 0, -0, 8, -18]);
  });
});

describe("つまみ", () => {
  it("画面を回していても、つまみに沿って左端から測る", () => {
    const box = { left: 100, top: 200, right: 200, bottom: 300 };
    expect(ratioAlong("none", box, { x: 125, y: 0 })).toBe(0.25);
    expect(ratioAlong("right", box, { x: 0, y: 225 })).toBe(0.25);
    expect(ratioAlong("left", box, { x: 0, y: 275 })).toBe(0.25);
    expect([90, 110, 150, 190, 250].map((x) => ratioAlong("none", box, { x, y: 0 }, 10))).toEqual([0, 0, 0.5, 1, 1]);
  });
});
