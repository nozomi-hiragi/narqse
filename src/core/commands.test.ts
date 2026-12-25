import { describe, expect, it, vi } from "vitest";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import {
  EXAMPLE_SONG, MAX_STEPS, STEPS_PER_BEAT, TEMPO_MIN, recordingSchema, songSchema, type Song,
} from "./song";
import { CommandError } from "./types";

function setup(initial: Song = { ...EXAMPLE_SONG, drums: [], melody: [] }) {
  const history = createHistory(initial);
  const transport = { play: vi.fn(async () => {}), stop: vi.fn() };
  const commands = createCommands({ history, transport });
  const call = (name: string, input?: unknown) => callCommand(commands, name, input);
  return { history, transport, commands, call };
}

describe("共通の命令", () => {
  it("一覧のすべてに説明と inputSchema が付いている", () => {
    const { commands } = setup();
    expect(commands.map((c) => c.name)).toEqual([
      "get_song", "add_note", "remove_note", "set_drum", "clear_song", "remove_recording",
      "set_tempo", "set_volume", "set_mixer", "set_effects", "set_space",
      "apply_effect_preset", "set_drum_kit", "set_bars", "set_melody_sound", "apply_drum_pattern", "apply_chords",
      "add_pattern", "select_pattern", "rename_pattern", "remove_pattern", "set_arrangement", "undo", "redo", "play", "stop",
    ]);
    for (const command of commands) {
      expect(command.description).not.toBe("");
      expect(command.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      const properties = (command.inputSchema.properties ?? {}) as Record<string, { description?: string }>;
      for (const property of Object.values(properties)) expect(property.description).toBeTruthy();
    }
  });

  it("音符とドラムを足して、消せる", async () => {
    const { history, call } = setup();
    await call("add_note", { pitch: "C4", start: 4, length: 4 });
    await call("set_drum", { sound: "kick", step: 0, on: true });
    expect(history.getSong().melody).toEqual([{ pitch: "C4", start: 4, length: 4 }]);
    expect(history.getSong().drums).toEqual([{ sound: "kick", step: 0 }]);
    await call("remove_note", { pitch: "C4", step: 7 });
    await call("set_drum", { sound: "kick", step: 0, on: false });
    expect(history.getSong().melody).toEqual([]);
    expect(history.getSong().drums).toEqual([]);
  });

  it("同じ高さで重なる古い音符は取り除き、隣や違う高さは残す", async () => {
    const { history, call } = setup();
    await call("add_note", { pitch: "C4", start: 0, length: 4 });
    await call("add_note", { pitch: "C4", start: 4, length: 4 });
    await call("add_note", { pitch: "E4", start: 2, length: 4 });
    const result = await call("add_note", { pitch: "C4", start: 3, length: 1 });
    expect(result).toEqual({ changed: true, removed: [{ pitch: "C4", start: 0, length: 4 }] });
    expect(history.getSong().melody).toEqual([
      { pitch: "E4", start: 2, length: 4 },
      { pitch: "C4", start: 3, length: 1 },
      { pitch: "C4", start: 4, length: 4 },
    ]);
    expect(songSchema.safeParse(history.getSong()).success).toBe(true);
  });

  it("変化がない操作は changed=false で、履歴に積まない", async () => {
    const { history, call } = setup();
    await expect(call("set_drum", { sound: "kick", step: 0, on: false })).resolves.toEqual({ changed: false });
    await expect(call("remove_note", { pitch: "C4", step: 0 })).resolves.toEqual({ changed: false });
    expect(history.canUndo()).toBe(false);
  });

  it.each([
    ["add_note", { pitch: "C4", start: 30, length: 3 }],
    ["add_note", { pitch: "Db4", start: 0, length: 1 }],
    ["add_note", { pitch: "C4", start: 32, length: 1 }],
    ["add_note", { pitch: "C4", start: 0, length: 0 }],
    ["set_tempo", { tempo: 39 }],
    ["set_tempo", { tempo: 120.5 }],
    ["set_volume", { target: "master", volume: 101 }],
    ["set_drum", { sound: "kick", step: 0 }],
    ["set_drum", { sound: "kick", step: 0, on: true, extra: 1 }],
    ["clear_song", { all: true }],
    ["play", null],
  ])("%s は誤った入力 %j を日本語の CommandError で弾く", async (name, input) => {
    const { history, call } = setup();
    const before = history.getSong();
    const error = await call(name, input).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CommandError);
    expect((error as CommandError).code).toBe("invalid_input");
    expect((error as Error).message).toMatch(/[ぁ-ん]/);
    expect(history.getSong()).toBe(before);
  });

  it("知らない名前は unknown_tool の CommandError", async () => {
    const { call } = setup();
    await expect(call("delete_all")).rejects.toMatchObject({
      name: "CommandError",
      code: "unknown_tool",
      message: expect.stringMatching(/命令はありません/),
    });
  });

  it("種類を指定しない CommandError は failed", () => {
    expect(new CommandError("失敗").code).toBe("failed");
  });

  it("曲の端ちょうどの音符は置ける", async () => {
    const { call } = setup();
    await expect(call("add_note", { pitch: "C6", start: 30, length: 2 })).resolves.toMatchObject({ changed: true });
  });

  it("clear_song はテンポと音量を残す", async () => {
    const { call } = setup(EXAMPLE_SONG);
    await call("set_tempo", { tempo: 90 });
    await call("clear_song");
    const { song } = (await call("get_song")) as { song: Song };
    const { patternId: _, patternName: __, otherPatterns: ___, arrangement: ____, ...example } = EXAMPLE_SONG;
    expect(song).toEqual({ ...example, tempo: 90, drums: [], melody: [] });
  });

  it("録音は get_song で長さだけが分かり、外しても undo で戻せる", async () => {
    const recording = { id: "abc", durationSec: 4, tempo: 120 };
    const { history, call } = setup({ ...EXAMPLE_SONG, recording });
    const { song } = (await call("get_song")) as { song: { recording: unknown } };
    expect(song.recording).toEqual({ durationSec: 4 });
    await call("set_volume", { target: "recording", volume: 30 });
    expect(history.getSong().volumes.recording).toBe(30);
    await call("remove_recording");
    expect(history.getSong().recording).toBeNull();
    await call("undo");
    expect(history.getSong().recording).toEqual(recording);
    await call("clear_song");
    expect(history.getSong().recording).toBeNull();
    await call("undo");
    expect(history.getSong().recording).toEqual(recording);
  });

  it("play と stop は再生側を呼び、履歴に積まない", async () => {
    const { history, transport, call } = setup();
    await call("play");
    await call("stop");
    expect(transport.play).toHaveBeenCalledOnce();
    expect(transport.stop).toHaveBeenCalledOnce();
    expect(history.canUndo()).toBe(false);
  });

  it("見本の曲はスキーマを満たす", () => {
    expect(songSchema.parse(EXAMPLE_SONG)).toEqual(EXAMPLE_SONG);
  });
});

describe("曲の長さ", () => {
  const song: Song = {
    ...EXAMPLE_SONG,
    drums: [{ sound: "kick", step: 0 }, { sound: "snare", step: 31 }],
    melody: [{ pitch: "C4", start: 0, length: 4 }, { pitch: "E4", start: 28, length: 4 }],
  };

  it("長くすると、省略時は今の中身をくり返し、undo 1回で戻る", async () => {
    const { history, call } = setup(song);
    await expect(call("set_bars", { bars: 8 })).resolves.toEqual({ changed: true, totalSteps: 128 });
    const next = history.getSong();
    expect(next.drums.map((hit) => hit.step)).toEqual([0, 31, 32, 63, 64, 95, 96, 127]);
    expect(next.melody.map((n) => n.start)).toEqual([0, 28, 32, 60, 64, 92, 96, 124]);
    expect(songSchema.parse(next)).toEqual(next);
    await call("undo");
    expect(history.getSong()).toBe(song);
    expect(history.canUndo()).toBe(false);
  });

  it("fill=empty は中身を変えずに長くする", async () => {
    const { history, call } = setup(song);
    await call("set_bars", { bars: 4, fill: "empty" });
    expect(history.getSong()).toEqual({ ...song, bars: 4 });
  });

  it("短くすると、はみ出す分を消し、またぐ音符は終わりで切る", async () => {
    const recording = { id: "a", durationSec: 40, tempo: 40 };
    const { history, call } = setup({ ...song, bars: 2 });
    await call("set_bars", { bars: 4, fill: "empty" });
    history.update((s) => ({ ...s, recording }));
    await call("add_note", { pitch: "G4", start: 30, length: 10 });
    await call("add_note", { pitch: "A4", start: 40, length: 2 });
    await call("set_drum", { sound: "clap", step: 32, on: true });
    const long = history.getSong();
    await call("set_bars", { bars: 2 });
    const short = history.getSong();
    expect(short.drums).toEqual(song.drums);
    expect(short.melody).toEqual([...song.melody, { pitch: "G4", start: 30, length: 2 }]);
    expect(short.recording).toEqual(recording);
    expect(songSchema.parse(short)).toEqual(short);
    await call("undo");
    expect(history.getSong()).toBe(long);
  });

  it("同じ長さは変化なし", async () => {
    const { history, call } = setup(song);
    await expect(call("set_bars", { bars: 2, fill: "empty" })).resolves.toMatchObject({ changed: false });
    expect(history.canUndo()).toBe(false);
  });

  it("くり返しても、同じ高さの音符は重ならない", async () => {
    const { history, call } = setup({ ...EXAMPLE_SONG, melody: [{ pitch: "C4", start: 0, length: 32 }] });
    await call("set_bars", { bars: 4 });
    expect(songSchema.safeParse(history.getSong()).success).toBe(true);
    expect(history.getSong().melody).toHaveLength(2);
  });

  it.each([
    ["add_note", { pitch: "C4", start: 30, length: 3 }],
    ["add_note", { pitch: "C4", start: 40, length: 1 }],
    ["remove_note", { pitch: "C4", step: 32 }],
    ["set_drum", { sound: "kick", step: 32, on: true }],
  ])("%s の %j は、今の長さと使える範囲を伝えて弾く", async (name, input) => {
    const { call } = setup();
    await expect(call(name, input)).rejects.toMatchObject({
      code: "invalid_input",
      message: expect.stringMatching(/2小節.*0〜31/),
    });
    await call("set_bars", { bars: 4 });
    await expect(call(name, input)).resolves.toBeTruthy();
  });

  it("選べない長さは弾く", async () => {
    const { call } = setup();
    await expect(call("set_bars", { bars: 3 })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("曲の長さをはみ出す中身は、スキーマを通らない", () => {
    expect(songSchema.safeParse({ ...EXAMPLE_SONG, drums: [{ sound: "kick", step: 32 }] }).success).toBe(false);
  });

  it("一番長い曲を一番遅いテンポで録っても、録音の上限に収まる", () => {
    const durationSec = MAX_STEPS * (60 / TEMPO_MIN / STEPS_PER_BEAT);
    expect(recordingSchema.safeParse({ id: "a", durationSec, tempo: TEMPO_MIN }).success).toBe(true);
  });
});

describe("メロディの音色", () => {
  it("set_melody_sound で変えて、undo で戻せる", async () => {
    const { history, call } = setup();
    await expect(call("set_melody_sound", { sound: "bell" })).resolves.toEqual({ changed: true });
    expect(history.getSong().melodySound).toBe("bell");
    await call("undo");
    expect(history.getSong().melodySound).toBe("soft");
    await expect(call("set_melody_sound", { sound: "drum" })).rejects.toMatchObject({ code: "invalid_input" });
  });
});
