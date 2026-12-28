import { describe, expect, it } from "vitest";
import { chordLaneNotes, namedChords } from "./chordLane";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { keyAt, scaleRole } from "./keys";
import { EXAMPLE_SONG, fillMissingSongFields, songSchema, type SongKey } from "./song";

const setup = () => {
  const history = createHistory(EXAMPLE_SONG);
  const commands = createCommands({ history, transport: { play: async () => {}, stop: () => {} } });
  return { history, song: history.getSong, call: (name: string, input?: unknown) => callCommand(commands, name, input) };
};
const names = (song: Parameters<typeof namedChords>[0]) => namedChords(song).map(({ name }) => name);

describe("キー", () => {
  it("主音、スケールの音、外れた音を分ける", () => {
    const minor: SongKey = { start: 0, key: "A", scale: "minor" };
    expect((["A3", "C4", "C#4", "G4", "G#4"] as const).map((pitch) => scaleRole(pitch, minor))).toEqual(["root", "in", "out", "in", "out"]);
  });

  it("途中に入れると、そこからのコードの名前と音だけが変わり、音符は動かない", async () => {
    const { call, song } = setup();
    await call("apply_progression", { progression: "p4536", to: "chords" });
    const before = song();
    await call("set_key", { key: "D", scale: "major", start: 32 });
    expect(names(before)).toEqual(["F", "G", "Em", "Am"]);
    expect(names(song())).toEqual(["F", "G", "F#m", "Bm"]);
    expect(chordLaneNotes(song())).not.toEqual(chordLaneNotes(before));
    expect(song().melody).toEqual(before.melody);
    expect([keyAt(song().keys, 31).key, keyAt(song().keys, 32).key]).toEqual(["C", "D"]);
    await call("remove_key", { start: 32 });
    expect(song()).toEqual(before);
  });

  it("同じ音を使う長調と短調では、コードは変わらない", async () => {
    const { call, song } = setup();
    await call("apply_progression", { progression: "p4536", to: "chords" });
    await call("set_key", { key: "A", scale: "minor" });
    expect(names(song())).toEqual(["F", "G", "Em", "Am"]);
  });

  it("曲の頭のキーは消せず、長さの外には入れられない", async () => {
    const { call } = setup();
    await expect(call("remove_key", { start: 0 })).rejects.toThrow("消せません");
    await expect(call("set_key", { key: "D", scale: "major", start: 32 })).rejects.toThrow();
  });

  it("長さを変えても、曲の決まりを守る", async () => {
    const { call, song } = setup();
    await call("set_bars", { bars: 4 });
    await call("set_key", { key: "D", scale: "major", start: 48 });
    await call("set_bars", { bars: 8 });
    expect(songSchema.safeParse(song()).error).toBeUndefined();
    await call("set_bars", { bars: 2 });
    expect(song().keys).toEqual(EXAMPLE_SONG.keys);
    expect(songSchema.safeParse(song()).error).toBeUndefined();
  });

  it("新しいパターンは、キーを引き継ぐ", async () => {
    const { call, song } = setup();
    await call("set_key", { key: "E", scale: "minor" });
    await call("add_pattern");
    expect(song().keys).toEqual([{ start: 0, key: "E", scale: "minor" }]);
  });
});

describe("コードを名前と高さで覚えていた版の曲", () => {
  it("名前と鳴る高さが同じまま開く", () => {
    const chords = [
      { name: "F", pitches: ["F3", "A3", "C4"], start: 0, length: 16 },
      { name: "F#m7", pitches: ["F#3", "A3", "C#4", "E4"], start: 16, length: 8 },
      { name: "A♭", pitches: ["G#3", "C4", "D#4"], start: 24, length: 8 },
    ];
    const { keys: _, ...rest } = EXAMPLE_SONG;
    const song = songSchema.parse(fillMissingSongFields({ ...rest, chords }));
    expect(namedChords(song).map(({ start, length }) => [start, length])).toEqual([[0, 16], [16, 8], [24, 8]]);
    expect(names(song)[0]).toBe("F");
    expect(names(song)[1]).toMatch(/^(F#|G♭)m7$/);
    const classes = (pitches: readonly string[]) => new Set(pitches.map((pitch) => pitch.replace(/\d/, "")));
    namedChords(song).forEach(({ pitches }, at) => expect(classes(pitches)).toEqual(classes(chords[at]!.pitches)));
  });
});
