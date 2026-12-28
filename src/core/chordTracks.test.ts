import { describe, expect, it, vi } from "vitest";
import { strikesOf } from "./chordBeats";
import { chordLaneNotes, laneLinks } from "./chordLane";
import { notesOf, onceNotes, repeatNotes, tracksOf } from "./chordTracks";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { CHORD_LINKS, CHORD_STYLES, EXAMPLE_SONG, songSchema, type ChordLink, type Song } from "./song";

const EMPTY: Song = { ...EXAMPLE_SONG, drums: {}, melody: [], bars: 4, keys: [{ start: 0, key: "C", scale: "major" }], chords: [], chordTracks: undefined };
const PROGRESSION = [{ degree: 4, type: "major" }, { degree: 5, type: "major" }, { degree: 3, type: "minor" }, { degree: 6, type: "minor" }] as const;
const OWN = { name: "王道", progression: PROGRESSION, bars: 4, notes: [0, 16, 32, 48].map((start) => ({ start, length: 16 })) };

async function setup() {
  const history = createHistory(EMPTY);
  const commands = createCommands({ history, transport: { play: vi.fn(async () => {}), stop: vi.fn() } });
  const call = (name: string, input: object = {}) => callCommand(commands, name, input);
  await call("set_chord_track", { track: 0, own: OWN });
  const degrees = () => history.getSong().chords.map(({ start, degree }) => `${start}:${degree}`);
  const played = () => chordLaneNotes(history.getSong()).map(({ pitch, start, length }) => `${start}:${pitch}/${length}`);
  return { history, call, degrees, played };
}

describe("コードのトラック", () => {
  it("間にノートを足すと、後ろのコードが1つずつずれる", async () => {
    const { history, call, degrees } = await setup();
    expect(degrees()).toEqual(["0:4", "16:5", "32:3", "48:6"]);
    await call("add_chord_note", { track: 0, start: 8, length: 8 });
    expect(degrees()).toEqual(["0:4", "8:5", "16:3", "32:6", "48:4"]);
    await call("remove_chord_note", { track: 0, start: 8 });
    expect(notesOf(history.getSong(), 0).map(({ start, length }) => [start, length])).toEqual([[0, 8], [16, 16], [32, 16], [48, 16]]);
    expect(songSchema.safeParse(history.getSong()).success).toBe(true);
  });

  it("トラックを足して消しても、ほかのトラックは変わらない", async () => {
    const { history, call } = await setup();
    const before = history.getSong().chords;
    await call("set_chord_track", { own: { ...OWN, name: "2本目" } });
    expect(tracksOf(history.getSong())).toHaveLength(2);
    await call("remove_chord_track", { track: 1 });
    expect(history.getSong().chords).toEqual(before);
  });

  it("くり返しのノートは、1回分にしてまた戻せる", () => {
    const notes = repeatNotes({ bars: 1, notes: [{ start: 0, length: 8 }, { start: 8, length: 8 }] }, 4);
    const once = onceNotes(4, notes);
    expect(once.bars).toBe(1);
    expect(repeatNotes(once, 4)).toEqual(notes);
  });
});

describe("コードの刻み", () => {
  it.each(CHORD_STYLES)("%s は、三和音でも四和音でも1小節に収まる", (style) => {
    for (const count of [3, 4]) {
      const hits = strikesOf(style, count, false, 16);
      expect(hits.length).toBeGreaterThan(0);
      for (const { tone, octave, start, length } of hits) {
        expect(tone).toBeLessThan(count);
        expect(Math.abs(octave)).toBeLessThanOrEqual(1);
        expect(start + length).toBeLessThanOrEqual(16);
      }
    }
  });

  it("コード1つだけの刻みは、そのコードだけに効き、トラックで選び直すとなくなる", async () => {
    const { call, played } = await setup();
    const held = played();
    await call("set_chord_style", { track: 0, start: 16, style: "quarter" });
    expect(played().filter((note) => note.startsWith("20:"))).toHaveLength(3);
    expect(played().filter((note) => note.startsWith("0:"))).toEqual(held.filter((note) => note.startsWith("0:")));
    await call("set_chord_style", { track: 0, start: 16 });
    expect(played()).toEqual(held);
    await call("set_chord_style", { track: 0, start: 16, style: "quarter" });
    await call("set_chord_style", { track: 0, style: "hold" });
    expect(played()).toEqual(held);
  });
});

describe("コードのつなぎ", () => {
  const link = (kind: ChordLink["kind"], length = 4) => ({ kind, length });

  it.each(CHORD_LINKS)("%s は、つなぎの範囲だけを変える", async (kind) => {
    const { history, call, played } = await setup();
    await call("set_chord_link", { track: 0, start: 0, link: link(kind) });
    const [found] = laneLinks(history.getSong());
    expect(found).toMatchObject({ start: 12, length: 4 });
    for (const { start, length } of found!.notes) {
      expect(start).toBeGreaterThanOrEqual(12);
      expect(start + length).toBeLessThanOrEqual(16);
    }
    expect(songSchema.safeParse(history.getSong()).success).toBe(true);
    await call("set_chord_link", { track: 0, start: 0 });
    expect(played().filter((note) => note.startsWith("0:"))).toEqual(["0:F3/16", "0:A3/16", "0:C4/16"]);
  });

  it("歩く低い音は、次のコードの低い音のとなりから着く", async () => {
    const { call, played } = await setup();
    await call("set_chord_link", { track: 0, start: 0, link: link("walk") });
    // F から G へ。F をもう一度通らないように、上から近づく
    expect(played().filter((note) => /^1[24]:/.test(note))).toEqual(["12:B3/2", "14:A3/2"]);
  });

  it("先取りは、次のコードの頭まで鳴らし直さずにのばす", async () => {
    const { call, played } = await setup();
    await call("set_chord_link", { track: 0, start: 0, link: link("early") });
    expect(played()).toContain("12:G3/20");
    expect(played().some((note) => note.startsWith("16:"))).toBe(false);
  });

  it("直した音は、境目を縮めて戻しても残る", async () => {
    const { call, played } = await setup();
    const notes = [{ offset: 0, before: 4, length: 2 }, { offset: 2, before: 2, length: 2 }];
    await call("set_chord_link", { track: 0, start: 0, link: { ...link("walk"), made: 4, notes } });
    const full = played();
    expect(full).toContain("12:G3/2");
    expect(full).toContain("14:A3/2");
    await call("set_chord_link", { track: 0, start: 0, link: { ...link("walk", 2), made: 4, notes } });
    expect(played()).not.toContain("12:G3/2");
    await call("set_chord_link", { track: 0, start: 0, link: { ...link("walk"), made: 4, notes } });
    expect(played()).toEqual(full);
  });
});
