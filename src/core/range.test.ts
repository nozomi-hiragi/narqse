import { describe, expect, it, vi } from "vitest";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { SHINKO } from "../presets/shinko";
import { EXAMPLE_SONG, songSchema, songSteps, startPhase, type Song } from "./song";

function setup(change: Partial<Song> = {}) {
  const history = createHistory({ ...EXAMPLE_SONG, ...change });
  const shift = vi.fn();
  const commands = createCommands({ history, transport: { play: async () => {}, stop() {}, shift } });
  const setBars = (input: object) => callCommand(commands, "set_bars", input);
  const move = (side: "start" | "end", by: number) => callCommand(commands, "move_edge", { side, by });
  const call = (name: string, input: object) => callCommand(commands, name, input);
  return { history, shift, setBars, move, call };
}

describe("曲の頭と終わりを動かす", () => {
  it("頭に足した小節は空で、中身は後ろへずれる", async () => {
    const { history, shift, move } = setup();
    const before = history.getSong();
    await move("start", 16);
    const song = history.getSong();
    expect(songSchema.parse(song)).toEqual(song);
    expect(song.bars).toBe(before.bars + 1);
    expect(song.melody).toEqual(before.melody.map((note) => ({ ...note, start: note.start + 16 })));
    for (const [row, steps] of Object.entries(before.drums)) expect(song.drums[row]).toEqual(steps.map((step) => step + 16));
    expect(song.keys).toHaveLength(before.keys.length);
    expect(shift).toHaveBeenCalledWith(16);
  });

  it("頭を足して消すと、元の曲に戻る", async () => {
    const { history, move } = setup();
    const before = history.getSong();
    await move("start", 32);
    await move("start", -32);
    expect(history.getSong()).toEqual(before);
  });

  it("頭を消すと、そこにあった分だけ消え、残ったコードは変わらない", async () => {
    const { history, setBars, move } = setup();
    await setBars({ bars: 4 });
    const before = history.getSong();
    await move("start", -16);
    const song = history.getSong();
    expect(songSchema.parse(song)).toEqual(song);
    expect(song.chords).toEqual(before.chords.filter(({ start }) => start >= 16).map((chord) => ({ ...chord, start: chord.start - 16 })));
  });

  it("終わりに空の小節を足し、半端な長さへもくり返して埋められる", async () => {
    const { history, setBars } = setup({ bars: 2 });
    const before = history.getSong();
    await setBars({ bars: 3, fill: "empty" });
    expect(history.getSong().melody).toEqual(before.melody);
    await setBars({ bars: 2 });
    await setBars({ bars: 5 });
    const song = history.getSong();
    expect(songSchema.parse(song)).toEqual(song);
    expect(song.drums).not.toEqual(before.drums);
  });

  it("声の録音は、頭を動かした分だけずれる", async () => {
    const { history, move } = setup({ recording: { id: "a", durationSec: 4, tempo: 120 } });
    await move("start", 16);
    expect(history.getSong().recording?.start).toBe(16);
    await move("start", -16);
    expect(history.getSong().recording?.start).toBeUndefined();
  });

  it("マス単位で動かせて、行って戻ると元に戻る", async () => {
    const { history, shift, move } = setup();
    const before = history.getSong();
    await move("start", 3);
    let song = history.getSong();
    expect(songSchema.parse(song)).toEqual(song);
    expect([song.bars, song.headCut, songSteps(song)]).toEqual([before.bars + 1, 13, before.bars * 16 + 3]);
    expect(song.melody).toEqual(before.melody.map((note) => ({ ...note, start: note.start + 3 })));
    expect(shift).toHaveBeenCalledWith(3);
    await move("start", -3);
    await move("end", 5);
    song = history.getSong();
    expect([song.bars, song.headCut, song.tailCut]).toEqual([before.bars + 1, undefined, 11]);
    await move("end", -5);
    expect(history.getSong()).toEqual(before);
  });

  it("短すぎる長さと、長すぎる長さは断る", async () => {
    const { history, move } = setup({ bars: 2 });
    const before = history.getSong();
    await expect(move("end", -29)).rejects.toThrow();
    await expect(move("start", 14 * 16 + 1)).rejects.toThrow();
    expect(history.getSong()).toBe(before);
  });

  it("頭が小節の途中でも、お手本のリズムは小節の線に合う", async () => {
    const { history, move, call } = setup();
    await call("apply_rhythm", { bars: 1, rows: [{ sound: "kick", steps: [0, 14] }] });
    const { drums } = history.getSong();
    await move("start", 4);
    await move("end", -3);
    await call("apply_rhythm", { bars: 1, rows: [{ sound: "kick", steps: [0, 14] }] });
    const song = history.getSong();
    expect(songSchema.parse(song)).toEqual(song);
    const row = Object.keys(drums)[0]!;
    expect(song.drums[row]!.slice(0, 3)).toEqual([2, 4, 18]);
    expect([song.headCut, song.tailCut]).toEqual([12, 3]);
    await call("set_bars", { bars: song.bars });
    expect(history.getSong().tailCut).toBeUndefined();
    await call("apply_progression", { progression: SHINKO[0]!.id, to: "chords" });
    expect(songSchema.parse(history.getSong())).toEqual(history.getSong());
    // 1小節目（4ステップ目）が進行の頭で、その前は進行の最後のコード
    const chords = history.getSong().chords.map(({ start, degree }) => [start, degree]);
    expect(chords.slice(0, 2)).toEqual([[0, SHINKO[0]!.chords.at(-1)!.degree], [4, SHINKO[0]!.chords[0]!.degree]]);
  });

  it("ドラムの音をまとめて動かして、端で止まる", async () => {
    const { history, call } = setup();
    await call("apply_rhythm", { bars: 1, rows: [{ sound: "kick", steps: [0, 8] }] });
    const [row] = Object.keys(history.getSong().drums);
    await call("change_drums", { hits: [{ row, step: 0 }, { row, step: 8 }], by: 1, down: 1 });
    const { drums, drumRows } = history.getSong();
    expect(drums[drumRows[drumRows.findIndex(({ id }) => id === row) + 1]!.id]).toEqual([1, 9]);
    expect(drums[row!]!.slice(0, 2)).toEqual([16, 24]);
    await call("change_drums", { hits: [{ row, step: 16 }], remove: true });
    expect(history.getSong().drums[row!]![0]).toBe(24);
  });

  it("頭をどこへ動かしても、1小節目の場所は変わらない", async () => {
    const { history, move } = setup();
    const before = history.getSong();
    const first = () => before.melody[0]!.start - history.getSong().melody.at(0)!.start - startPhase(history.getSong());
    expect(startPhase(before)).toBe(0);
    for (const by of [3, 13, 16, 5, -5, -16, -16]) {
      await move("start", by);
      expect(first()).toBe(0);
      expect(songSchema.parse(history.getSong())).toEqual(history.getSong());
    }
    expect(history.getSong()).toEqual(before);
    await move("start", -2);
    expect(startPhase(history.getSong())).toBe(2);
    expect([history.getSong().headCut, history.getSong().firstBar]).toEqual([2, 1]);
  });
});
