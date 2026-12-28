import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { callCommand, createCommands } from "../../core/commands";
import { createHistory } from "../../core/history";
import { BARS_OPTIONS, EXAMPLE_SONG, KEY_NAMES, pitchMidi, songSchema } from "../../core/song";
import { CHORD_TYPES, chordPitches } from "../../live/chords";
import { findShinko, SHINKO, shinkoNotes, shinkoSlots, shinkoSteps } from ".";
import schema from "./shinko.schema.json";

const names = (id: string, keyRoot = 0) => shinkoSlots(findShinko(id)!, keyRoot).map(({ name }) => name).join(" ");

describe("64種類のファイル", () => {
  it("フォルダのファイルが全部、IDと同じ名前で、重なりなく一覧に入っている", () => {
    const files = readdirSync(new URL(".", import.meta.url)).filter((file) => /^p.*\.json$/.test(file));
    expect(SHINKO.map(({ id }) => `${id}.json`).sort()).toEqual(files.sort());
    expect(SHINKO).toHaveLength(64);
  });

  it("スキーマに合い、IDがコードの度数と合う", () => {
    const parser = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]);
    for (const each of SHINKO) {
      expect(parser.safeParse(each).error, each.id).toBeUndefined();
      const degrees = each.chords.map(({ degree, shift }) => `${shift === -1 ? "b" : shift === 1 ? "s" : ""}${degree}`).join("");
      expect(each.id.replace(/-.*/, "")).toBe(`p${degrees}`);
    }
    expect(schema.$defs.chord.properties.type.enum).toEqual([...CHORD_TYPES]);
  });
});

describe("コード名", () => {
  it("度数で文字を決め、shift で♭か#を付ける", () => {
    expect(names("p4536")).toBe("F G Em Am");
    expect(names("pb6b71", 3)).toBe("C♭ D♭ E♭");
    expect(names("p13362s145")).toBe("C Em/B Edim/B♭ A7 Dm C#aug F/C G7");
    expect(names("p2b21", 8)).toBe("B♭m7 B♭♭7 A♭maj7");
    expect(names("p1s125", 6)).toBe("F# F##dim7 G#m7 C#7");
  });

  it("12キー全部で、名前の音と、鳴る一番低い音が合う", () => {
    const pitchClass = (name: string) =>
      ([0, 2, 4, 5, 7, 9, 11]["CDEFGAB".indexOf(name[0]!)]! + name.split("#").length - name.split("♭").length + 12) % 12;
    const letter = (name: string) => "CDEFGAB".indexOf(name[0]!);
    for (let key = 0; key < 12; key++) {
      const tonic = letter(shinkoSlots(findShinko("p12")!, key)[0]!.name);
      for (const each of SHINKO) {
        shinkoSlots(each, key).forEach(({ chord, name }, index) => {
          const { degree, bass } = each.chords[index]!;
          const [root, low = root] = name.split("/").map((part) => /^[A-G](#+|♭+)?/.exec(part)![0]);
          expect(pitchClass(root!), `${each.id} ${name}`).toBe(chord.root);
          expect(pitchClass(low!), `${each.id} ${name}`).toBe(pitchMidi(chordPitches(chord)[0]!) % 12);
          expect(letter(root!)).toBe((tonic + degree - 1) % 7);
          expect(letter(low!)).toBe((tonic + (bass ?? { degree }).degree - 1) % 7);
        });
      }
    }
  });
});

describe("長さ", () => {
  it("省略は1小節、0.5は半小節", () => {
    const slots = shinkoSlots(findShinko("p173625144b736b3b6251625")!, 0);
    expect(slots.slice(0, 4).map(({ start, length }) => [start, length])).toEqual([[0, 16], [16, 8], [24, 8], [32, 8]]);
    expect(shinkoSteps(findShinko("p173625144b736b3b6251625")!)).toBe(12 * 16);
    expect(shinkoSteps(findShinko("p4536")!)).toBe(4 * 16);
  });

  it.each(BARS_OPTIONS)("%i小節で、全部の進行が全部のキーで曲の決まりを守り、終わりまで埋まる", (bars) => {
    for (const each of SHINKO) {
      for (const [at, key] of KEY_NAMES.entries()) {
        const melody = shinkoNotes(each, [{ start: 0, key, scale: "major" }], bars);
        expect(Math.max(...melody.map((n) => n.start + n.length))).toBe(bars * 16);
        if (at === 0) {
          expect(songSchema.safeParse({ ...EXAMPLE_SONG, bars, drums: {}, melody }).error, each.id).toBeUndefined();
        }
      }
    }
  });
});

describe("apply_progression", () => {
  const setup = () => {
    const history = createHistory(EXAMPLE_SONG);
    const commands = createCommands({ history, transport: { play: async () => {}, stop: () => {} } });
    return { history, call: (input: unknown) => callCommand(commands, "apply_progression", input) };
  };

  it("入る長さまでパターンを伸ばし、ドラムもくり返し、undo 1回で戻る", async () => {
    const { history, call } = setup();
    expect(await call({ progression: "p4536", key: "D#", mode: "replace" })).toEqual({ changed: true, bars: 4, cut: false });
    expect(history.getSong().melody).toEqual(shinkoNotes(findShinko("p4536")!, [{ start: 0, key: "D#", scale: "major" }], 4));
    expect(history.getSong().drums.r1).toHaveLength(EXAMPLE_SONG.drums.r1!.length * 2);
    history.undo();
    expect(history.getSong()).toEqual(EXAMPLE_SONG);
  });

  it("8小節より長い進行は切り、そのことを返す", async () => {
    const { history, call } = setup();
    expect(await call({ progression: "p111144115415" })).toEqual({ changed: true, bars: 8, cut: true });
    expect(songSchema.safeParse(history.getSong()).error).toBeUndefined();
  });
});
