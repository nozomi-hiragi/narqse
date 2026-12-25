import { describe, expect, it } from "vitest";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { DEFAULT_MIX, isAudible } from "./mixer";
import { EXAMPLE_SONG, fillMissingSongFields, songSchema } from "./song";

function setup() {
  const history = createHistory(EXAMPLE_SONG);
  const commands = createCommands({ history, transport: { play: async () => {}, stop() {} } });
  return { history, call: (input: unknown) => callCommand(commands, "set_mixer", input) };
}

describe("ミキサー", () => {
  it("ミキサーがない版で保存した曲は、初期値で開ける", () => {
    const { mixer: _, ...old } = EXAMPLE_SONG;
    expect(songSchema.parse(fillMissingSongFields(old))).toEqual({ ...EXAMPLE_SONG, mixer: DEFAULT_MIX });
  });

  it("渡した項目だけを変え、元に戻せる", async () => {
    const { history, call } = setup();
    await expect(call({ track: "melody", pan: -30, reverb: 40 })).resolves.toEqual({ changed: true });
    expect(history.getSong().mixer.melody).toEqual({ mute: false, solo: false, pan: -30, reverb: 40, delay: 0 });
    expect(history.getSong().mixer.drums).toEqual(DEFAULT_MIX.drums);
    history.undo();
    expect(history.getSong()).toBe(EXAMPLE_SONG);
  });

  it("同じ値や項目なしでは変えない", async () => {
    const { history, call } = setup();
    await expect(call({ track: "drums" })).resolves.toEqual({ changed: false });
    await expect(call({ track: "drums", pan: 0 })).resolves.toEqual({ changed: false });
    expect(history.canUndo()).toBe(false);
  });

  it("ミュートは押すごとに戻せる", async () => {
    const { history, call } = setup();
    await call({ track: "drums", mute: true });
    await call({ track: "drums", mute: false });
    history.undo();
    expect(history.getSong().mixer.drums.mute).toBe(true);
  });

  it("範囲の外は断る", () => {
    const { call } = setup();
    return expect(call({ track: "drums", pan: 101 })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("ソロがあればソロだけ鳴り、ミュートが優先する", () => {
    const solo = { ...DEFAULT_MIX, melody: { ...DEFAULT_MIX.melody, solo: true } };
    expect([isAudible(solo, "melody"), isAudible(solo, "drums")]).toEqual([true, false]);
    const both = { ...DEFAULT_MIX, melody: { ...DEFAULT_MIX.melody, solo: true, mute: true } };
    expect(isAudible(both, "melody")).toBe(false);
  });
});
