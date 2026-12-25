import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, PITCHES, type Note } from "../core/song";
import { listenMidi, parseMidi } from "./midi";
import { DEFAULT_KEYMAP, LOWER_KEYMAP } from "./keymap";
import { keyCodeFor, keyToPitch, midiToPitch } from "./pitch";
import { createPlayer } from "./player";
import { quantizeNote } from "./quantize";

describe("音の高さの変換", () => {
  it("白鍵はそのまま、黒鍵は1つ下の白鍵", () => {
    expect(midiToPitch(60)).toBe("C4");
    expect(midiToPitch(61)).toBe("C4");
    expect(midiToPitch(70)).toBe("A4");
    expect(midiToPitch(84)).toBe("C6");
    expect(midiToPitch(85)).toBe("C6");
  });
  it("範囲外はオクターブ単位で中に入れる", () => {
    expect(midiToPitch(59)).toBe("B4");
    expect(midiToPitch(36)).toBe("C4");
    expect(midiToPitch(86)).toBe("D5");
    expect(midiToPitch(96)).toBe("C6");
    for (let midi = 0; midi < 128; midi++) expect(PITCHES).toContain(midiToPitch(midi));
  });
  it("パソコンのキーとオクターブ", () => {
    expect(keyToPitch("KeyA", 0, DEFAULT_KEYMAP)).toBe("C4");
    expect(keyToPitch("KeyK", 0, DEFAULT_KEYMAP)).toBe("C5");
    expect(keyToPitch("KeyK", 1, DEFAULT_KEYMAP)).toBe("C6");
    expect(keyToPitch("KeyL", 0, DEFAULT_KEYMAP)).toBeNull();
    expect(keyToPitch("KeyZ", 0, DEFAULT_KEYMAP)).toBeNull();
    expect(keyToPitch("KeyZ", 0, LOWER_KEYMAP)).toBe("C4");
    expect(keyCodeFor("C5", 0, DEFAULT_KEYMAP)).toBe("KeyK");
    expect(keyCodeFor("C5", 1, DEFAULT_KEYMAP)).toBe("KeyA");
    expect(keyCodeFor("C4", 1, DEFAULT_KEYMAP)).toBeNull();
  });
});

describe("quantizeNote", () => {
  it("一番近いステップに丸め、長さは最低1", () => {
    expect(quantizeNote(3.4, 2.1, 32)).toEqual({ start: 3, length: 3 });
    expect(quantizeNote(3.6, 0.1, 32)).toEqual({ start: 4, length: 1 });
  });
  it("曲の終わりに丸まったら先頭にする", () => {
    expect(quantizeNote(31.7, 2.3, 32)).toEqual({ start: 0, length: 2 });
    expect(quantizeNote(31.7, 0.1, 32)).toEqual({ start: 0, length: 1 });
  });
  it("曲の終わりを越えたら終わりまでで切る", () => {
    expect(quantizeNote(30, 6, 32)).toEqual({ start: 30, length: 2 });
    expect(quantizeNote(0, 80, 32)).toEqual({ start: 0, length: 32 });
  });
});

function setup({ recording = true, playing = true } = {}) {
  const off = vi.fn();
  const engine = { noteOn: vi.fn(() => off), position: () => 30 as number | null, isPlaying: () => playing };
  const placed: Note[] = [];
  let time = 0;
  const player = createPlayer({
    engine,
    getSong: () => ({ ...EXAMPLE_SONG, tempo: 150 }), // 1ステップ = 100ms
    isRecording: () => recording,
    place: (note) => void placed.push(note),
    onChange: () => {},
    now: () => time,
  });
  return { player, engine, off, placed, wait: (ms: number) => (time += ms) };
}

describe("createPlayer", () => {
  it("離したときに、鳴らした高さで記録する", () => {
    const { player, engine, placed, wait } = setup();
    player.press("a", "E4");
    wait(400);
    player.release("a");
    expect(engine.noteOn).toHaveBeenCalledWith("E4");
    expect(placed).toEqual([{ pitch: "E4", start: 30, length: 2 }]);
  });
  it("同じ高さは、最後に離すまで1つの音", () => {
    const { player, engine, off, placed } = setup();
    player.press("a", "C4");
    player.press("b", "C4");
    player.release("a");
    expect(off).not.toHaveBeenCalled();
    player.release("b");
    expect(engine.noteOn).toHaveBeenCalledTimes(1);
    expect(off).toHaveBeenCalledTimes(1);
    expect(placed).toHaveLength(1);
  });
  it("記録がオフ、停止中、部品が消えるときは置かない", () => {
    for (const options of [{ recording: false }, { playing: false }]) {
      const { player, off, placed } = setup(options);
      player.press("a", "C4");
      player.releaseAll();
      expect(off).toHaveBeenCalled();
      expect(placed).toEqual([]);
    }
    const { player, off, placed } = setup();
    player.press("a", "C4");
    player.silence();
    expect(off).toHaveBeenCalled();
    expect(placed).toEqual([]);
  });
});

describe("MIDI", () => {
  it("ノートオンとオフだけを読む", () => {
    expect(parseMidi([0x91, 60, 100])).toEqual({ type: "on", channel: 1, note: 60 });
    expect(parseMidi([0x90, 60, 0])?.type).toBe("off");
    expect(parseMidi([0x80, 60, 64])?.type).toBe("off");
    expect(parseMidi([0xb0, 64, 127])).toBeNull();
    expect(parseMidi([0xf8])).toBeNull();
  });
  it("機器を抜いたら音を止める", () => {
    const { player, off } = setup({ recording: false });
    const input = { id: "1", name: "鍵盤", state: "connected", onmidimessage: null as null | ((e: unknown) => void) };
    const access = { inputs: new Map([["1", input]]), onstatechange: null as null | (() => void) };
    const names: string[][] = [];
    listenMidi(access as unknown as MIDIAccess, player, (list) => names.push(list));
    input.onmidimessage!({ data: [0x90, 61, 90] });
    access.inputs.clear();
    access.onstatechange!();
    expect(off).toHaveBeenCalledTimes(1);
    expect(names).toEqual([["鍵盤"], []]);
  });
});
