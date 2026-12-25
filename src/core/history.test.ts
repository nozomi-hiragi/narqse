import { describe, expect, it, vi } from "vitest";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { EXAMPLE_SONG as base, type Song } from "./song";
import type { History } from "./types";

const at = (tempo: number): Song => ({ ...base, tempo });
const set = (history: History, song: Song, mergeKey?: string) => history.update(() => song, mergeKey);

describe("履歴", () => {
  it("元に戻して、やり直せる。新しい変更でやり直し側は消える", () => {
    const history = createHistory(base);
    set(history, at(100));
    set(history, at(120));
    expect(history.undo()).toBe(true);
    expect(history.getSong().tempo).toBe(100);
    expect(history.redo()).toBe(true);
    expect(history.getSong().tempo).toBe(120);
    history.undo();
    set(history, at(130));
    expect(history.canRedo()).toBe(false);
  });

  it("戻すものがなければ false", () => {
    const history = createHistory(base);
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
  });

  it("変化がなければ積まず、通知もしない", () => {
    const history = createHistory(base);
    const listener = vi.fn();
    history.subscribe(listener);
    set(history, { ...base });
    expect(history.canUndo()).toBe(false);
    expect(history.getSong()).toBe(base);
    expect(listener).not.toHaveBeenCalled();
  });

  it("同じ種類が1秒以内に続いたらまとめ、空けば分ける", () => {
    let time = 0;
    const history = createHistory(base, () => time);
    set(history, at(100), "set_tempo");
    time = 900;
    set(history, at(101), "set_tempo");
    time = 1800;
    set(history, at(102), "set_tempo");
    time = 2900;
    set(history, at(103), "set_tempo");
    history.undo();
    expect(history.getSong().tempo).toBe(102);
    history.undo();
    expect(history.getSong().tempo).toBe(base.tempo);
    expect(history.canUndo()).toBe(false);
  });

  it("種類が違えばまとめない", () => {
    const history = createHistory(base, () => 0);
    set(history, at(100), "set_tempo");
    set(history, { ...at(100), volumes: { ...base.volumes, master: 10 } }, "set_volume:master");
    history.undo();
    expect(history.getSong()).toEqual(at(100));
  });

  it("undo や redo の直後はまとめない", () => {
    const history = createHistory(base, () => 0);
    set(history, at(100), "set_tempo");
    history.undo();
    history.redo();
    set(history, at(101), "set_tempo");
    history.undo();
    expect(history.getSong().tempo).toBe(100);
  });

  it("まとめた結果が元の値に戻ったら、履歴に残さない", () => {
    const history = createHistory(base, () => 0);
    set(history, at(100), "set_tempo");
    set(history, at(base.tempo), "set_tempo");
    expect(history.canUndo()).toBe(false);
  });

  it("上限は100", () => {
    const history = createHistory(at(40));
    for (let tempo = 41; tempo <= 200; tempo++) set(history, at(tempo));
    let count = 0;
    while (history.undo()) count++;
    expect(count).toBe(100);
    expect(history.getSong().tempo).toBe(100);
  });
});

describe("AIからの変更", () => {
  it("続けて呼んでも1つずつ戻せる。画面の操作の直後でもまとめない", async () => {
    const history = createHistory(base, () => 0);
    const transport = { play: async () => {}, stop: () => {} };
    const screen = createCommands({ history, transport });
    const ai = createCommands({ history, transport, merge: false });
    await callCommand(screen, "set_tempo", { tempo: 100 });
    await callCommand(ai, "set_tempo", { tempo: 101 });
    await callCommand(ai, "set_tempo", { tempo: 102 });
    await callCommand(screen, "set_tempo", { tempo: 103 });
    for (const tempo of [102, 101, 100, base.tempo]) {
      history.undo();
      expect(history.getSong().tempo).toBe(tempo);
    }
  });

  it("set_volume と set_mixer もまとめない", async () => {
    const history = createHistory(base, () => 0);
    const ai = createCommands({ history, transport: { play: async () => {}, stop: () => {} }, merge: false });
    await callCommand(ai, "set_volume", { target: "master", volume: 10 });
    await callCommand(ai, "set_volume", { target: "master", volume: 20 });
    await callCommand(ai, "set_mixer", { track: "drums", pan: 10 });
    await callCommand(ai, "set_mixer", { track: "drums", pan: 20 });
    let count = 0;
    while (history.undo()) count++;
    expect(count).toBe(4);
  });
});
