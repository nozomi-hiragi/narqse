import { describe, expect, it, vi } from "vitest";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { EXAMPLE_SONG, songSchema, type Song } from "./song";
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
      "get_song", "add_note", "remove_note", "set_drum", "clear_song",
      "set_tempo", "set_volume", "undo", "redo", "play", "stop",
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
    ["add_note", { pitch: "C#4", start: 0, length: 1 }],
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
    expect(song).toEqual({ ...EXAMPLE_SONG, tempo: 90, drums: [], melody: [] });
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
