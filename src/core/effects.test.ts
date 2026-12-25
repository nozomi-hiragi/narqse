import { describe, expect, it } from "vitest";
import { callCommand, createCommands } from "./commands";
import {
  DEFAULT_EFFECTS, EFFECT_PRESETS, EFFECT_PRESET_IDS, effectPresetOf, effectsSchema,
} from "./effects";
import { createHistory } from "./history";
import { EXAMPLE_SONG, fillMissingSongFields, songSchema } from "./song";

function setup() {
  const history = createHistory(EXAMPLE_SONG);
  const commands = createCommands({ history, transport: { play: async () => {}, stop() {} } });
  return { history, call: (name: string, input: unknown) => callCommand(commands, name, input) };
}

describe("音の加工とドラムの音色", () => {
  it.each([
    ["set_effects", { track: "melody", tone: -30, width: 40 }],
    ["set_space", { space: "church" }],
    ["apply_effect_preset", { preset: "power" }],
    ["set_drum_kit", { kit: "electro" }],
  ])("%s は値を変え、同じ値では変えず、undo 1回で戻る", async (name, input) => {
    const { history, call } = setup();
    await expect(call(name, input)).resolves.toEqual({ changed: true });
    expect(songSchema.parse(history.getSong())).toEqual(history.getSong());
    await expect(call(name, input)).resolves.toEqual({ changed: false });
    history.undo();
    expect(history.getSong()).toBe(EXAMPLE_SONG);
    expect(history.canUndo()).toBe(false);
  });

  it("set_effects は渡した項目だけを変える", async () => {
    const { history, call } = setup();
    await call("set_effects", { track: "melody", tone: -30, width: 40 });
    expect(history.getSong().effects).toEqual({
      ...DEFAULT_EFFECTS,
      melody: { tone: -30, low: 0, drive: 0, width: 40 },
    });
    await expect(call("set_effects", { track: "drums" })).resolves.toEqual({ changed: false });
  });

  it("apply_effect_preset は響きの場所とミキサーを変えない", async () => {
    const { history, call } = setup();
    await call("set_space", { space: "room" });
    await call("apply_effect_preset", { preset: "retro" });
    expect(history.getSong().effects).toEqual({ space: "room", ...EFFECT_PRESETS.retro.tracks });
    expect(history.getSong().mixer).toBe(EXAMPLE_SONG.mixer);
  });

  it.each([
    ["set_effects", { track: "drums", tone: -101 }],
    ["set_effects", { track: "drums", low: 101 }],
    ["set_effects", { track: "drums", drive: -1 }],
    ["set_effects", { track: "drums", width: 101 }],
    ["set_effects", { track: "master", tone: 0 }],
    ["set_space", { space: "cave" }],
    ["apply_effect_preset", { preset: "loud" }],
    ["set_drum_kit", { kit: "jazz" }],
  ])("%s の %j は断る", async (name, input) => {
    const { history, call } = setup();
    await expect(call(name, input)).rejects.toMatchObject({ name: "CommandError", code: "invalid_input" });
    expect(history.getSong()).toBe(EXAMPLE_SONG);
  });

  it("項目がない版で保存した曲は、初期値で開ける", () => {
    const { effects: _, drumKit: __, ...old } = EXAMPLE_SONG;
    expect(songSchema.parse(fillMissingSongFields(old))).toEqual({
      ...EXAMPLE_SONG,
      effects: DEFAULT_EFFECTS,
      drumKit: "standard",
    });
  });

  it.each(EFFECT_PRESET_IDS)("おまかせの %s は範囲内で、自分だと分かる", (id) => {
    const effects = { ...DEFAULT_EFFECTS, ...EFFECT_PRESETS[id].tracks };
    expect(effectsSchema.safeParse(effects).success).toBe(true);
    expect(effectPresetOf(effects)).toBe(id);
  });
});
