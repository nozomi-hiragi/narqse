import { describe, expect, it, vi } from "vitest";
import { createRhythmStore, nextRhythmName } from "../storage/rhythms";
import { soundingMelody } from "./chordLane";
import { callCommand, createCommands } from "./commands";
import { applyRhythm, drumHits, drumRowNames, kitForSound, rhythmOf } from "./drumRows";
import { createHistory } from "./history";
import { DRUM_SOUNDS, DRUMS_BY_ROLE, EXAMPLE_SONG, fillMissingSongFields, FIRST_DRUM_ROWS, songSchema, type Song } from "./song";

/** パターンAとBの両方に、ドラムがある曲。 */
const TWO: Song = {
  ...EXAMPLE_SONG,
  drums: { r1: [0], r2: [4] },
  otherPatterns: [{ id: "B", name: "", bars: 2, drums: { r1: [2, 6] }, chords: [], melody: [], bass: [] }],
  arrangement: ["A", "B"],
};

function setup(initial: Song = TWO) {
  const history = createHistory(initial);
  const commands = createCommands({ history, transport: { play: vi.fn(async () => {}), stop: vi.fn() } });
  const call = (name: string, input?: unknown) => callCommand(commands, name, input);
  return { history, call, song: () => history.getSong() };
}

describe("音の役割", () => {
  it("8つの役割に、全部の音が1回ずつ入る", () => {
    expect(DRUMS_BY_ROLE.map(({ name }) => name)).toEqual([
      "キック", "スネア", "クラップ", "ハイハット", "タム", "シンバル", "パーカッション", "効果音",
    ]);
    expect(DRUMS_BY_ROLE.flatMap(({ sounds }) => sounds).sort()).toEqual([...DRUM_SOUNDS].sort());
  });
});

describe("ドラムの行の命令", () => {
  it("同じ音の行を何本でも足せて、名前が重ならない", async () => {
    const { call, song } = setup();
    await expect(call("add_drum_row", { sound: "kick" })).resolves.toEqual({ changed: true, row: "r5" });
    await expect(call("add_drum_row", { sound: "kick" })).resolves.toEqual({ changed: true, row: "r6" });
    expect([...drumRowNames(song().drumRows).values()]).toEqual([
      "バスドラム", "スネア", "ハイハット", "クラップ", "バスドラム 2", "バスドラム 3",
    ]);
    await call("set_drum", { row: "r5", step: 10, on: true });
    expect(song().drums).toEqual({ r1: [0], r2: [4], r5: [10] });
    await call("undo");
    await call("undo");
    expect(song().drumRows).toHaveLength(5);
  });

  it("行は32本まで", async () => {
    const { call, song } = setup();
    for (let i = 4; i < 32; i++) await call("add_drum_row", { sound: "kick" });
    await expect(call("add_drum_row", { sound: "kick" })).rejects.toThrow("32本まで");
    await expect(call("set_drum", { sound: "ride", step: 0, on: true })).rejects.toThrow("32本まで");
    expect(songSchema.safeParse(song()).success).toBe(true);
  });

  it("消すと、全部のパターンのドラムも消えて、undo で戻る", async () => {
    const { call, song } = setup();
    await expect(call("remove_drum_row", { row: "r1" })).resolves.toEqual({ changed: true, removedHits: 3 });
    expect(song().drumRows.map(({ id }) => id)).toEqual(["r2", "r3", "r4"]);
    expect(song().drums).toEqual({ r2: [4] });
    expect(song().otherPatterns[0]!.drums).toEqual({});
    await call("undo");
    expect(song()).toEqual(TWO);
  });

  it("ない行と、最後の1行は消せない", async () => {
    const { call } = setup({ ...EXAMPLE_SONG, drumRows: [FIRST_DRUM_ROWS[0]!], drums: {} });
    await expect(call("remove_drum_row", { row: "r2" })).rejects.toThrow("ありません");
    await expect(call("remove_drum_row", { row: "r1" })).rejects.toThrow("最後の行");
  });

  it("音を変えても、打った位置は残る。使っている音にも変えられる", async () => {
    const { call, song } = setup();
    await expect(call("change_drum_row", { row: "r1", sound: "snare" })).resolves.toEqual({ changed: true });
    expect(song().drumRows.map(({ sound }) => sound)).toEqual(["snare", "snare", "hihat", "clap"]);
    expect(song().drums).toEqual(TWO.drums);
  });

  it("set_drum は row と sound のどちらか1つだけを受け付ける", async () => {
    const { call } = setup();
    await expect(call("set_drum", { step: 0, on: true })).rejects.toThrow("どちらか");
    await expect(call("set_drum", { row: "r1", sound: "kick", step: 0, on: true })).rejects.toThrow("どちらか");
    await expect(call("set_drum", { row: "r9", step: 0, on: true })).rejects.toThrow("ありません");
    await expect(call("set_drum", { sound: "ride", step: 0, on: false })).resolves.toEqual({ changed: false });
  });
});

describe("キットの番号", () => {
  it("キットを替えると、その番号の行の音だけが変わり、位置は残る", async () => {
    const { call, song } = setup();
    await expect(call("change_drum_row", { row: "r2", slot: 2 })).rejects.toThrow("2番のキットはありません");
    await call("set_drum_kit", { kit: "live", slot: 2 });
    await call("change_drum_row", { row: "r2", slot: 2 });
    const kits = () => drumHits(song(), song()).map(({ row, kit, step }) => [row, kit, step]);
    expect(kits()).toEqual([["r1", "standard", 0], ["r2", "live", 4]]);
    await call("set_drum_kit", { kit: "retro", slot: 2 });
    expect(kits()).toEqual([["r1", "standard", 0], ["r2", "retro", 4]]);
    expect([kitForSound(song(), "snare"), kitForSound(song(), "ride")]).toEqual(["retro", "standard"]);
    // 番号を省くと、一番小さい番号
    await call("set_drum_kit", { kit: "electro" });
    expect(song().kits).toEqual({ 1: "electro", 2: "retro" });
  });

  it("外すと、使っていた行は残った番号に移る。最後の1つは外せない", async () => {
    const { call, song } = setup();
    await call("set_drum_kit", { kit: "live", slot: 2 });
    await call("remove_drum_kit", { slot: 1 });
    expect(song().kits).toEqual({ 2: "live" });
    expect(song().drumRows.every(({ slot }) => slot === 2)).toBe(true);
    expect(songSchema.safeParse(song()).success).toBe(true);
    await expect(call("remove_drum_kit", { slot: 2 })).rejects.toThrow("最後のキット");
  });
});

describe("行のない音を鳴らす", () => {
  it.each([
    ["set_drum", { sound: "ride", step: 0, on: true }],
    ["write_pattern", { drums: { ride: [0] } }],
  ])("%s は行を下に足し、undo で行も戻る", async (name, input) => {
    const { call, song } = setup();
    await call(name, input);
    expect(song().drumRows.at(-1)).toEqual({ id: "r5", sound: "ride", slot: 1 });
    expect(songSchema.safeParse(song()).success).toBe(true);
    await call("undo");
    expect(song()).toEqual(TWO);
  });

  it("write_pattern は全部の音を受け付け、行のIDでも書ける", async () => {
    const { call, song } = setup();
    await call("write_pattern", { drums: Object.fromEntries(DRUM_SOUNDS.map((sound) => [sound, [0]])) });
    expect(song().drumRows.map(({ sound }) => sound)).toEqual(DRUM_SOUNDS);
    await call("write_pattern", { drumRows: { r2: [8, 4] } });
    expect(song().drums).toMatchObject({ r1: [0], r2: [4, 8] });
    await expect(call("write_pattern", { drumRows: { r99: [0] } })).rejects.toThrow("ありません");
  });

  it("お手本を入れると、足りない行が足される。clear_song は行を残す", async () => {
    const { call, song } = setup({ ...EXAMPLE_SONG, drumRows: FIRST_DRUM_ROWS.slice(0, 2), drums: {} });
    await call("apply_drum_pattern", { pattern: "eight_beat" });
    expect(songSchema.safeParse(song()).success).toBe(true);
    const rows = song().drumRows;
    expect(rows.map(({ sound }) => sound)).toContain("hihat");
    await call("clear_song");
    expect(song().drumRows).toEqual(rows);
  });
});

describe("リズムの保存", () => {
  it("取り出して入れ直すと元どおりで、同じ音の行も上から順に入る", () => {
    const drumRows = [...FIRST_DRUM_ROWS, { id: "r5", sound: "kick" as const, slot: 1 as const }];
    const song: Song = { ...EXAMPLE_SONG, drumRows, drums: { r1: [0, 20], r5: [10] } };
    const rhythm = rhythmOf(song);
    expect(applyRhythm({ ...song, drums: { r2: [1] } }, rhythm).drums).toEqual(song.drums);
    // 行が足りない曲では足し、長い曲ではくり返す
    const long = applyRhythm({ ...EXAMPLE_SONG, bars: 4 }, rhythm);
    expect(long.drumRows).toHaveLength(5);
    expect(long.drums).toEqual({ r1: [0, 20, 32, 52], r5: [10, 42] });
    expect(songSchema.safeParse(applyRhythm(EXAMPLE_SONG, { ...rhythm, bars: 8 })).success).toBe(true);
  });

  it("壊れたリズムだけを捨てて読み、名前は重ならない", () => {
    const good = { name: "マイリズム 1", bars: 2, rows: [{ sound: "kick", steps: [0] }] };
    const text = JSON.stringify([good, { name: "x" }, { ...good, rows: [{ sound: "kick", steps: [99] }] }]);
    const storage = { getItem: () => text, setItem: () => {} };
    const store = createRhythmStore(storage);
    expect(store.get()).toEqual([good]);
    expect(nextRhythmName(store.get())).toBe("マイリズム 2");
  });
});

describe("コードの段", () => {
  it("apply_progression で入れると、メロディは変わらず、一緒に鳴る", async () => {
    const { call, song } = setup();
    await call("apply_progression", { progression: "p4536", to: "chords" });
    expect(song().chords.map(({ name, start }) => [name, start])).toEqual([["F", 0], ["G", 16], ["Em", 32], ["Am", 48]]);
    expect(song().melody).toHaveLength(EXAMPLE_SONG.melody.length * 2);
    expect(songSchema.safeParse(song()).success).toBe(true);
    expect(soundingMelody(song()).length).toBeGreaterThan(song().melody.length);
    // 長さを変えると、コードも切れる、くり返す
    await call("set_bars", { bars: 2 });
    expect(song().chords).toHaveLength(2);
    await call("set_bars", { bars: 8 });
    expect(song().chords).toHaveLength(8);
    await call("clear_chords");
    expect(song().chords).toEqual([]);
  });

  it("メロディと同じ高さで重なる音は、メロディだけを鳴らす", () => {
    const melody = [{ pitch: "C4" as const, start: 4, length: 2 }];
    const chords = [{ name: "C", pitches: ["C4" as const, "E4" as const], start: 0, length: 16 }];
    expect(soundingMelody({ melody, chords })).toEqual([...melody, { pitch: "E4", start: 0, length: 16 }]);
  });
});

describe("保存データ", () => {
  // 前の版が保存した形を、そのまま書いておく
  const { kits: _, chords: __, ...rest } = TWO;
  const old = {
    ...rest,
    drumKit: "live",
    drumRows: ["snare", "kick", "cowbell"],
    drums: [{ sound: "kick", step: 0 }, { sound: "snare", step: 4 }, { sound: "kick", step: 8 }],
    otherPatterns: [{ id: "B", name: "", bars: 2, drums: [{ sound: "cowbell", step: 2 }], melody: [], bass: [] }],
  };

  it("音の種類で覚えていた版の曲は、キット・行・位置をそのままにして開く", () => {
    const song = songSchema.parse(fillMissingSongFields(old));
    expect(song.kits).toEqual({ 1: "live" });
    expect(song.drumRows.map(({ id, sound, slot }) => [id, sound, slot])).toEqual([["r1", "snare", 1], ["r2", "kick", 1], ["r3", "cowbell", 1]]);
    expect(song.drums).toEqual({ r1: [4], r2: [0, 8] });
    expect(song.otherPatterns[0]).toMatchObject({ drums: { r3: [2] }, chords: [] });
    // 開き直しても変わらない
    expect(songSchema.parse(fillMissingSongFields(JSON.parse(JSON.stringify(song))))).toEqual(song);
  });

  it("行とキットがなかった版の曲は、初めの4行と標準のキットで開く", () => {
    const { drumRows: _, drumKit: __, ...older } = { ...old, otherPatterns: [], arrangement: ["A"] };
    const song = songSchema.parse(fillMissingSongFields(older));
    expect(song).toMatchObject({ kits: { 1: "standard" }, drumRows: FIRST_DRUM_ROWS, drums: { r1: [0, 8], r2: [4] } });
  });

  it.each([
    ["壊れたドラム", { drums: [{ sound: "kick" }] }],
    ["知らない音", { drums: [{ sound: "gong", step: 0 }] }],
    ["読めない行", { drumRows: "kick" }],
  ])("前の形の%sは断る", (_, patch) => {
    expect(songSchema.safeParse(fillMissingSongFields({ ...old, ...patch })).success).toBe(false);
  });

  it.each([
    ["行のIDの重複", { drumRows: [...FIRST_DRUM_ROWS, FIRST_DRUM_ROWS[0]!] }],
    ["行がない", { drumRows: [] }],
    ["キットがない", { kits: {} }],
    ["登録していない番号の行", { kits: { 2: "live" } }],
    ["行のないドラム", { drums: { r9: [0] } }],
    ["ほかのパターンに行のないドラム", { drumRows: FIRST_DRUM_ROWS.slice(1), drums: {} }],
    ["同じ所の重なり", { drums: { r1: [0, 0] } }],
  ])("%sは断る", (_, patch) => {
    expect(songSchema.safeParse({ ...TWO, ...patch }).success).toBe(false);
  });
});
