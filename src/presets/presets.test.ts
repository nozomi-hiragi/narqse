import { describe, expect, it } from "vitest";
import { createCommands, callCommand } from "../core/commands";
import { createHistory } from "../core/history";
import { BARS_OPTIONS, EXAMPLE_SONG, songSchema, type Song } from "../core/song";
import { bassNotes, BASS_STYLE_IDS } from "./bass";
import { chordNotes, PROGRESSION_IDS } from "./chords";
import { applyRhythm } from "../core/drumRows";
import { DRUM_PATTERN_IDS, drumPatternRhythm } from "./drums";

const empty = (bars: Song["bars"]): Song => ({ ...EXAMPLE_SONG, bars, drums: {}, melody: [] });

describe.each(BARS_OPTIONS)("お手本（%i小節）", (bars) => {
  it.each(DRUM_PATTERN_IDS)("ドラム %s は曲の決まりを守り、最後の小節まで入る", (id) => {
    const song = applyRhythm(empty(bars), drumPatternRhythm(id));
    expect(songSchema.safeParse(song).error).toBeUndefined();
    expect(Object.values(song.drums).flat().some((step) => step >= (bars - 1) * 16)).toBe(true);
  });

  it.each(PROGRESSION_IDS)("コード %s は曲の決まりを守り、曲の終わりまで埋まる", (id) => {
    const melody = chordNotes(id, bars);
    expect(songSchema.safeParse({ ...empty(bars), melody }).error).toBeUndefined();
    expect(Math.max(...melody.map((n) => n.start + n.length))).toBe(bars * 16);
  });
});

describe.each(BARS_OPTIONS)("ベースのお手本（%i小節）", (bars) => {
  it.each(PROGRESSION_IDS.flatMap((id) => BASS_STYLE_IDS.map((style) => [id, style] as const)))(
    "%s の %s は曲の決まりを守り、曲の終わりまで埋まる",
    (id, style) => {
      const bass = bassNotes(id, style, bars);
      expect(songSchema.safeParse({ ...empty(bars), bass }).error).toBeUndefined();
      expect(Math.max(...bass.map((n) => n.start + n.length))).toBe(bars * 16);
    },
  );
});

describe("ベースの弾き方", () => {
  it("根の音を、のばすか8分で刻むかオクターブで交互にする", () => {
    expect(bassNotes("royal", "root", 2)[0]).toEqual({ pitch: "F3", start: 0, length: 8 });
    expect(bassNotes("royal", "eighth", 2).slice(0, 4).map((n) => n.pitch)).toEqual(["F3", "F3", "F3", "F3"]);
    expect(bassNotes("royal", "octave", 2).slice(0, 4).map((n) => n.pitch)).toEqual(["F3", "F4", "F3", "F4"]);
  });
});

describe("お手本を入れる命令", () => {
  const setup = () => {
    const history = createHistory(EXAMPLE_SONG);
    const commands = createCommands({ history, transport: { play: async () => {}, stop: () => {} } });
    return { history, commands, call: (name: string, input: unknown) => callCommand(commands, name, input) };
  };

  it("apply_drum_pattern はドラムを置き換え、undo で戻せる", async () => {
    const { history, call } = setup();
    await call("apply_drum_pattern", { pattern: "four_on_floor" });
    expect(history.getSong().drums).toEqual(applyRhythm(EXAMPLE_SONG, drumPatternRhythm("four_on_floor")).drums);
    expect(history.getSong().melody).toEqual(EXAMPLE_SONG.melody);
    history.undo();
    expect(history.getSong()).toEqual(EXAMPLE_SONG);
  });

  it("apply_chords は省略すると足し、replace では置き換える", async () => {
    const { history, call } = setup();
    await call("apply_chords", { progression: "royal" });
    expect(songSchema.safeParse(history.getSong()).error).toBeUndefined();
    expect(history.getSong().melody).toEqual(expect.arrayContaining(chordNotes("royal", 2)));
    expect(history.getSong().melody).toContainEqual({ pitch: "E4", start: 0, length: 2 });
    await call("apply_chords", { progression: "sad", mode: "replace" });
    expect(history.getSong().melody).toEqual(chordNotes("sad", 2));
  });

  it("apply_bass はベースだけを置き換え、undo 1回で戻る", async () => {
    const { history, call } = setup();
    await call("apply_bass", { progression: "royal", style: "eighth" });
    await call("apply_bass", { progression: "sad", style: "root" });
    expect(history.getSong().bass).toEqual(bassNotes("sad", "root", 2));
    expect(history.getSong().melody).toEqual(EXAMPLE_SONG.melody);
    history.undo();
    expect(history.getSong().bass).toEqual(bassNotes("royal", "eighth", 2));
  });

  it("説明に選べる名前が入る", () => {
    const { commands } = setup();
    const text = (name: string) => commands.find((c) => c.name === name)!.description;
    for (const id of DRUM_PATTERN_IDS) expect(text("apply_drum_pattern")).toContain(id);
    for (const id of PROGRESSION_IDS) expect(text("apply_chords")).toContain(id);
    for (const id of [...PROGRESSION_IDS, ...BASS_STYLE_IDS]) expect(text("apply_bass")).toContain(id);
  });
});
