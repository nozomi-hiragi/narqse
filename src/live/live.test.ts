import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, KEY_PITCHES, PITCHES, type Note, type NotePart } from "../core/song";
import { listenMidi, parseMidi } from "./midi";
import { DEFAULT_KEYMAP, PIANO_KEYMAP } from "./keymap";
import { keyCodesFor, keyToPitch, midiToPitch } from "./pitch";
import { createPlayer } from "./player";
import { createLiveInput } from "./liveInput";
import { backdate, quantizeNote } from "./quantize";

describe("音の高さの変換", () => {
  it("範囲の中は黒鍵もそのまま", () => {
    expect(midiToPitch(48)).toBe("C3");
    expect(midiToPitch(61)).toBe("C#4");
    expect(midiToPitch(84)).toBe("C6");
  });
  it("範囲外はオクターブ単位で中に入れる", () => {
    expect([midiToPitch(24), midiToPitch(108)]).toEqual(["C1", "C8"]);
    expect(midiToPitch(23)).toBe("B1");
    expect(midiToPitch(13)).toBe("C#1");
    expect(midiToPitch(109)).toBe("C#7");
    for (let midi = 0; midi < 128; midi++) expect(PITCHES).toContain(midiToPitch(midi));
  });
  it("A〜Zと数字の全部のキーに、低い音から半音ずつ割り当てる", () => {
    const codes = [
      ...[..."ZXCVBNMASDFGHJKLQWERTYUIOP"].map((letter) => `Key${letter}`),
      ...[..."1234567890"].map((digit) => `Digit${digit}`),
    ];
    expect(new Set(codes).size).toBe(36);
    expect(codes.map((code) => keyToPitch(code, DEFAULT_KEYMAP))).toEqual(KEY_PITCHES.slice(0, 36));
    expect(keyCodesFor("C6", DEFAULT_KEYMAP, "us")).toEqual([]);
    expect(keyToPitch("Comma", DEFAULT_KEYMAP)).toBeNull();
  });
  it("ピアノの並び", () => {
    const pitches = ["KeyZ", "KeyS", "KeyM", "KeyQ", "Digit2", "Digit0", "KeyP"].map((code) =>
      keyToPitch(code, PIANO_KEYMAP),
    );
    expect(pitches).toEqual(["C3", "C#3", "B3", "C4", "C#4", "D#5", "E5"]);
    expect(keyCodesFor("F5", PIANO_KEYMAP, "us")).toEqual([]);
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
    expect(engine.noteOn).toHaveBeenCalledWith("E4", "melody");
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
  it("同じ音の2つのキーは、片方を離しても鳴り続け、最後に離すまでの1つの音符になる", () => {
    const { player, engine, off, placed, wait } = setup();
    player.press("key:KeyA", "E4");
    wait(50);
    player.press("key:KeyN", "E4");
    wait(50);
    player.release("key:KeyA");
    expect(off).not.toHaveBeenCalled();
    wait(100);
    player.release("key:KeyN");
    expect(engine.noteOn).toHaveBeenCalledTimes(1);
    expect(off).toHaveBeenCalledTimes(1);
    expect(placed).toEqual([{ pitch: "E4", start: 30, length: 2 }]);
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

describe("弾いている途中で列が切り替わる", () => {
  it("離した音は押し始めた列に入り、音も止まる", () => {
    let part: NotePart = "bass";
    const off = vi.fn();
    const placed: [Note, NotePart][] = [];
    const player = createPlayer({
      engine: { noteOn: () => off, position: () => 30, isPlaying: () => true },
      getSong: () => EXAMPLE_SONG,
      isRecording: () => true,
      getPart: () => part,
      place: (note, to) => void placed.push([note, to]),
      onChange: () => {},
      now: () => 0,
    });
    player.press("a", "C4");
    part = "melody";
    player.release("a");
    expect(off).toHaveBeenCalledTimes(1);
    expect(placed.map(([, to]) => to)).toEqual(["bass"]);
  });
});

describe("押している間に曲が短くなる", () => {
  function shorten(position: number) {
    let bars: 2 | 4 = 4;
    const placed: Note[] = [];
    let time = 0;
    const player = createPlayer({
      engine: { noteOn: () => () => {}, position: () => position, isPlaying: () => true },
      getSong: () => ({ ...EXAMPLE_SONG, bars, tempo: 150 }),
      isRecording: () => true,
      place: (note) => void placed.push(note),
      onChange: () => {},
      now: () => time,
    });
    player.press("a", "C#4");
    time = 800;
    bars = 2;
    player.release("a");
    return placed;
  }
  it("離した時点の長さに収め、入らなければ置かない", () => {
    expect(shorten(30)).toEqual([{ pitch: "C#4", start: 30, length: 2 }]);
    expect(shorten(40)).toEqual([]);
  });
});

describe("録音のカウント中", () => {
  function record(position: number | null) {
    const placed: Note[] = [];
    let time = 0;
    const player = createPlayer({
      engine: { noteOn: () => () => {}, position: () => position, isPlaying: () => true },
      getSong: () => ({ ...EXAMPLE_SONG, tempo: 150 }),
      isRecording: () => true,
      place: (note) => void placed.push(note),
      onChange: () => {},
      now: () => time,
    });
    player.press("a", "C4");
    time = 100;
    player.release("a");
    return placed;
  }
  it("記録しないが、鳴り始めの直前は先頭にする", () => {
    expect(record(-8)).toEqual([]);
    expect(record(-0.6)).toEqual([]);
    expect(record(null)).toEqual([]);
    expect(record(-0.4)).toEqual([{ pitch: "C4", start: 0, length: 1 }]);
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

describe("スマホから弾く", () => {
  it("弾いた時刻まで位置を戻し、くり返しの頭より前は前の周の終わりにする", () => {
    // テンポ150は1ステップ100ms
    expect(backdate(10, 200, 150, 32)).toBeCloseTo(8);
    expect(backdate(1, 300, 150, 32)).toBeCloseTo(30);
    expect(backdate(0.1, 40, 150, 32)).toBeCloseTo(-0.3);
    // カウント中は、前の周がない
    expect(backdate(-2, 100, 150, 32)).toBeCloseTo(-3);
  });
  it("鳴らさなくても記録は働き、長さは変わらない", () => {
    const { player, engine, placed, wait } = setup();
    player.press("phone:1", "E4", { silent: true, ago: 200 });
    wait(400);
    player.release("phone:1");
    expect(engine.noteOn).not.toHaveBeenCalled();
    expect(placed).toEqual([{ pitch: "E4", start: 28, length: 4 }]);
  });
  it("同じ高さをPCでも弾くと鳴り、PCの指を離すと止まる", () => {
    const { player, engine, off } = setup({ recording: false });
    player.press("phone:1", "C4", { silent: true });
    player.press("key:a", "C4");
    expect(engine.noteOn).toHaveBeenCalledTimes(1);
    player.release("key:a");
    expect(off).toHaveBeenCalledTimes(1);
    player.release("phone:1");
    expect(off).toHaveBeenCalledTimes(1);
  });
  it.each([true, false])("ドラムは silent=%s でも記録し、鳴らさないときは叩かない", (silent) => {
    const hitDrum = vi.fn();
    const act = vi.fn();
    const live = createLiveInput({
      player: setup().player,
      engine: { hitDrum, position: () => 10, isPlaying: () => true },
      getSong: () => ({ ...EXAMPLE_SONG, tempo: 150, drums: [] }),
      isRecording: () => true,
      act,
    });
    live.drum("kick", { silent, ago: 200 });
    expect(act).toHaveBeenCalledWith("set_drum", { sound: "kick", step: 8, on: true });
    expect(hitDrum).toHaveBeenCalledTimes(silent ? 0 : 1);
  });
});
