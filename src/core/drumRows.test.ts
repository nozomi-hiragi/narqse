import { describe, expect, it, vi } from "vitest";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { DEFAULT_DRUM_ROWS, DRUM_SOUNDS, EXAMPLE_SONG, fillMissingSongFields, songSchema, type Song } from "./song";

/** パターンAとBの両方に、ドラムがある曲。 */
const TWO: Song = {
  ...EXAMPLE_SONG,
  drums: [{ sound: "kick", step: 0 }, { sound: "snare", step: 4 }],
  otherPatterns: [
    { id: "B", name: "", bars: 2, drums: [{ sound: "kick", step: 2 }, { sound: "kick", step: 6 }], melody: [], bass: [] },
  ],
  arrangement: ["A", "B"],
};

function setup(initial: Song = TWO) {
  const history = createHistory(initial);
  const commands = createCommands({ history, transport: { play: vi.fn(async () => {}), stop: vi.fn() } });
  const call = (name: string, input?: unknown) => callCommand(commands, name, input);
  return { history, call, song: () => history.getSong() };
}

describe("ドラムの行の命令", () => {
  it("足して、undo と redo ができる。同じ音は足せない", async () => {
    const { call, song } = setup();
    await expect(call("add_drum_row", { sound: "cowbell" })).resolves.toEqual({ changed: true });
    expect(song().drumRows).toEqual([...DEFAULT_DRUM_ROWS, "cowbell"]);
    await call("undo");
    expect(song().drumRows).toEqual(DEFAULT_DRUM_ROWS);
    await call("redo");
    expect(song().drumRows).toContain("cowbell");
    await expect(call("add_drum_row", { sound: "kick" })).rejects.toThrow("もうあります");
  });

  it("消すと、全部のパターンのドラムも消えて、undo で戻る", async () => {
    const { call, song } = setup();
    await expect(call("remove_drum_row", { sound: "kick" })).resolves.toEqual({ changed: true, removedHits: 3 });
    expect(song().drumRows).not.toContain("kick");
    expect(song().drums).toEqual([{ sound: "snare", step: 4 }]);
    expect(song().otherPatterns[0]!.drums).toEqual([]);
    await call("undo");
    expect(song()).toEqual(TWO);
  });

  it("ない行と、最後の1行は消せない", async () => {
    const { call } = setup({ ...TWO, drumRows: ["kick"], drums: [], otherPatterns: [], arrangement: ["A"] });
    await expect(call("remove_drum_row", { sound: "snare" })).rejects.toThrow("ありません");
    await expect(call("remove_drum_row", { sound: "kick" })).rejects.toThrow("最後の行");
  });

  it("音を変えると、全部のパターンが変わる", async () => {
    const { call, song } = setup();
    await expect(call("change_drum_row", { from: "kick", to: "rim" })).resolves.toEqual({ changed: true, swapped: false });
    expect(song().drumRows).toEqual(["rim", "snare", "hihat", "clap"]);
    expect(song().otherPatterns[0]!.drums.map((hit) => hit.sound)).toEqual(["rim", "rim"]);
    await call("undo");
    expect(song()).toEqual(TWO);
    await call("redo");
    expect(song().drumRows[0]).toBe("rim");
    await expect(call("change_drum_row", { from: "kick", to: "rim" })).rejects.toThrow("ありません");
  });

  it("使っている音へ変えると、入れ替わる", async () => {
    const { call, song } = setup();
    await expect(call("change_drum_row", { from: "kick", to: "snare" })).resolves.toEqual({ changed: true, swapped: true });
    expect(song().drumRows).toEqual(["snare", "kick", "hihat", "clap"]);
    expect(song().drums).toEqual([{ sound: "snare", step: 0 }, { sound: "kick", step: 4 }]);
  });
});

describe("行のない音を鳴らす", () => {
  it.each([
    ["set_drum", { sound: "ride", step: 0, on: true }],
    ["write_pattern", { drums: { ride: [0] } }],
  ])("%s は行を下に足し、undo で行も戻る", async (name, input) => {
    const { call, song } = setup();
    await call(name, input);
    expect(song().drumRows).toEqual([...DEFAULT_DRUM_ROWS, "ride"]);
    expect(songSchema.safeParse(song()).success).toBe(true);
    await call("undo");
    expect(song()).toEqual(TWO);
  });

  it("write_pattern は全部の音を受け付ける", async () => {
    const { call, song } = setup();
    await call("write_pattern", { drums: Object.fromEntries(DRUM_SOUNDS.map((sound) => [sound, [0]])) });
    expect(song().drumRows).toEqual(DRUM_SOUNDS);
  });

  it("お手本を入れると、足りない行が足される。clear_song は行を残す", async () => {
    const { call, song } = setup({ ...TWO, drumRows: ["kick", "snare"] });
    await call("apply_drum_pattern", { pattern: "eight_beat" });
    expect(songSchema.safeParse(song()).success).toBe(true);
    expect(song().drumRows).toContain("hihat");
    const rows = song().drumRows;
    await call("clear_song");
    expect(song().drumRows).toEqual(rows);
  });
});

describe("保存データ", () => {
  it("drumRows がない版の曲は、初めの4行で開く", () => {
    const { drumRows: _, ...old } = TWO;
    expect(songSchema.parse(fillMissingSongFields(old))).toEqual(TWO);
  });

  it.each([
    ["行の重複", { drumRows: [...DEFAULT_DRUM_ROWS, "kick"] }],
    ["行がない", { drumRows: [] }],
    ["選んでいるパターンに行のないドラム", { drumRows: ["snare"], otherPatterns: [], arrangement: ["A"] }],
    ["ほかのパターンに行のないドラム", { drumRows: ["snare"], drums: [] }],
  ])("%sは断る", (_, patch) => {
    expect(songSchema.safeParse({ ...TWO, ...patch }).success).toBe(false);
  });
});
