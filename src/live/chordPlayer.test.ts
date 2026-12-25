import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, type Note, type Pitch } from "../core/song";
import { createChordPlayer } from "./chordPlayer";
import { createPlayer } from "./player";

function setup() {
  const log: string[] = [];
  const placed: Note[] = [];
  let time = 0;
  const player = createPlayer({
    engine: {
      noteOn: (pitch) => {
        log.push(`on ${pitch}`);
        return () => log.push(`off ${pitch}`);
      },
      isPlaying: () => true,
      position: () => 0,
    },
    getSong: () => EXAMPLE_SONG,
    isRecording: () => true,
    place: (note) => placed.push(note),
    onChange: () => {},
    now: () => (time += 100),
  });
  const onChange = vi.fn();
  return { log, placed, onChange, chords: createChordPlayer(player, onChange) };
}

const C: Pitch[] = ["C3", "E3", "G3"];
const Am: Pitch[] = ["A3", "C3", "E3"];

describe("和音を弾く", () => {
  it("全部の音を鳴らし、離すと全部止めて記録する", () => {
    const { log, placed, onChange, chords } = setup();
    chords.press("key:KeyA", 0, C);
    expect(log).toEqual(["on C3", "on E3", "on G3"]);
    chords.release("key:KeyA");
    expect(log.slice(3)).toEqual(["off C3", "off E3", "off G3"]);
    expect(placed.map((note) => note.pitch)).toEqual(C);
    expect(onChange.mock.calls).toEqual([[0], [null]]);
  });
  it("次の和音を押すと前を切ってから鳴らし、同じ音も鳴り直す。前のキーを離しても止まらない", () => {
    const { log, chords } = setup();
    chords.press("key:KeyA", 0, C);
    log.length = 0;
    chords.press("key:KeyS", 5, Am);
    expect(log).toEqual(["off C3", "off E3", "off G3", "on A3", "on C3", "on E3"]);
    log.length = 0;
    chords.release("key:KeyA");
    expect(log).toEqual([]);
    chords.release("key:KeyS");
    expect(log).toEqual(["off A3", "off C3", "off E3"]);
  });
  it("同じ指で押し直しても鳴り直す", () => {
    const { log, chords } = setup();
    chords.press("pointer:1", 0, C);
    log.length = 0;
    chords.press("pointer:1", 0, C);
    expect(log).toEqual(["off C3", "off E3", "off G3", "on C3", "on E3", "on G3"]);
  });
  it("前の名前でまとめて離す。全部離すのは何度呼んでもよい", () => {
    const { log, onChange, chords } = setup();
    chords.press("pointer:1", 0, C);
    chords.releasePrefix("key:");
    expect(onChange).toHaveBeenCalledTimes(1);
    chords.releaseAll();
    chords.releaseAll();
    expect(log).toHaveLength(6);
    expect(onChange.mock.calls).toEqual([[0], [null]]);
  });
});
