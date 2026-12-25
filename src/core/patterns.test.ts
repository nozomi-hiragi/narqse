import { afterEach, describe, expect, it, vi } from "vitest";
import { exportSections, MAX_EXPORT_SEC, PRE_ROLL_SEC, renderSong, TAIL_SEC } from "../audio/render";
import { parseSong } from "../storage/autosave";
import { readSongFile } from "../storage/songfile";
import { callCommand, createCommands } from "./commands";
import { createHistory } from "./history";
import { allPatterns } from "./patterns";
import { EXAMPLE_SONG, songSchema, type Song } from "./song";

// 公開ずみの版が保存した形を、そのまま書いておく（今の EXAMPLE_SONG から作らない）
const first = {
  version: 1,
  bars: 2,
  tempo: 100,
  volumes: { master: 80, drums: 80, melody: 70 },
  drums: [{ sound: "kick", step: 0 }],
  melody: [{ pitch: "C4", start: 28, length: 4 }],
};
const track = { mute: false, solo: false, pan: 0, reverb: 0, delay: 0 };
const published = {
  ...first,
  bars: 8,
  volumes: { ...first.volumes, recording: 80 },
  recording: { id: "voice", durationSec: 2, tempo: 100 },
  mixer: { drums: track, melody: track, recording: track },
  melodySound: "piano",
};

describe("パターンがなかった版の曲", () => {
  it.each([["最初の版", first], ["公開ずみの版", published]])("%s の曲は、パターンAだけの曲として開ける", (_, old) => {
    const song = parseSong(JSON.stringify(old))!;
    expect(song).toMatchObject({ patternId: "A", patternName: "", otherPatterns: [], arrangement: ["A"] });
    expect(song).toMatchObject({ bars: old.bars, drums: old.drums, melody: old.melody });
  });

  it("書き出したファイルも開ける", () => {
    const file = { format: "narqse-song", version: 1, name: "前の曲", song: published };
    expect(readSongFile(JSON.stringify(file)).song).toMatchObject({ patternId: "A", arrangement: ["A"] });
  });
});

function setup(initial: Song = EXAMPLE_SONG) {
  const history = createHistory(initial);
  const transport = { play: vi.fn(async () => {}), stop: vi.fn() };
  const commands = createCommands({ history, transport });
  const call = (name: string, input?: unknown) => callCommand(commands, name, input);
  const song = () => history.getSong();
  return { history, transport, call, song };
}

describe("パターンの命令", () => {
  it("足すと選び、命令は選んだパターンだけに働く", async () => {
    const { call, song } = setup();
    await expect(call("add_pattern", { name: "サビ" })).resolves.toEqual({ changed: true, id: "B" });
    expect(song()).toMatchObject({ patternId: "B", patternName: "サビ", drums: [], melody: [], bars: 2 });
    await call("set_bars", { bars: 4 });
    await call("set_drum", { sound: "kick", step: 40, on: true });
    await call("select_pattern", { id: "A" });
    expect(song()).toMatchObject({ bars: 2, drums: EXAMPLE_SONG.drums, melody: EXAMPLE_SONG.melody });
    expect(allPatterns(song())[1]).toMatchObject({ id: "B", bars: 4, drums: [{ sound: "kick", step: 40 }] });
    expect(songSchema.safeParse(song()).success).toBe(true);
    expect(parseSong(JSON.stringify(song()))).toEqual(song());
  });

  it("複製は中身を写し、8つを超えては足せない", async () => {
    const { call, song } = setup();
    await call("add_pattern", { copy: true });
    expect(song().drums).toEqual(EXAMPLE_SONG.drums);
    for (let i = 0; i < 6; i++) await call("add_pattern");
    await expect(call("add_pattern")).rejects.toThrow("8つまで");
  });

  it("消すと並びと、そのパターンの録音からも外れる", async () => {
    const recording = { id: "r", durationSec: 1, tempo: 110, pattern: "B" as const };
    const { call, song, history } = setup();
    await call("add_pattern");
    history.update((current) => ({ ...current, recording }));
    await call("set_arrangement", { arrangement: ["A", "B", "A", "B"] });
    await call("remove_pattern", { id: "B" });
    expect(song()).toMatchObject({ patternId: "A", arrangement: ["A", "A"], recording: null, otherPatterns: [] });
    await expect(call("remove_pattern")).rejects.toThrow("最後のパターン");
    await call("undo");
    expect(song()).toMatchObject({ patternId: "B", arrangement: ["A", "B", "A", "B"], recording });
  });

  it("並びが空になるときは、残ったパターンを置く", async () => {
    const { call, song } = setup();
    await call("add_pattern");
    await call("set_arrangement", { arrangement: ["B"] });
    await call("remove_pattern", { id: "B" });
    expect(song().arrangement).toEqual(["A"]);
  });

  it("ないパターンは並べられない", async () => {
    const { call } = setup();
    await expect(call("set_arrangement", { arrangement: ["A", "B"] })).rejects.toThrow("パターン B はありません");
    await expect(call("select_pattern", { id: "C" })).rejects.toThrow("ありません");
    await expect(call("set_arrangement", { arrangement: [] })).rejects.toThrow("正しくありません");
    await expect(call("set_arrangement", { arrangement: Array(33).fill("A") })).rejects.toThrow("正しくありません");
  });

  it("選ぶだけでは履歴に積まず、元に戻すと変わったパターンを開く", async () => {
    const { call, song, history } = setup();
    await call("add_pattern");
    await call("set_drum", { sound: "kick", step: 0, on: true });
    await call("select_pattern", { id: "A" });
    await call("undo");
    // Bの変更を戻したので、Bを見せる
    expect(song()).toMatchObject({ patternId: "B", drums: [] });
    await call("select_pattern", { id: "A" });
    await call("redo");
    expect(song()).toMatchObject({ patternId: "B", drums: [{ sound: "kick", step: 0 }] });
    await call("set_tempo", { tempo: 90 });
    await call("select_pattern", { id: "A" });
    await call("undo");
    // テンポだけなら、開いているパターンは変えない
    expect(song()).toMatchObject({ patternId: "A", tempo: 110 });
    expect(history.canRedo()).toBe(true);
  });

  it("clear_song は、ほかのパターンとその録音を残す", async () => {
    const recording = { id: "r", durationSec: 1, tempo: 110 };
    const { call, song } = setup({ ...EXAMPLE_SONG, recording });
    await call("add_pattern", { copy: true });
    await call("clear_song");
    expect(song()).toMatchObject({ drums: [], melody: [], recording });
    expect(allPatterns(song())[0]!.drums).toEqual(EXAMPLE_SONG.drums);
  });

  it("get_song で全部の中身が読め、play に mode を渡せる", async () => {
    const { call, transport } = setup();
    await call("add_pattern", { name: "サビ" });
    const result = (await call("get_song")) as Record<string, unknown>;
    expect(result).toMatchObject({ selectedPattern: "B", arrangement: ["A"], totalSteps: 32 });
    expect(result.patterns).toMatchObject([{ id: "A", drums: EXAMPLE_SONG.drums }, { id: "B", name: "サビ" }]);
    await call("play", { mode: "song" });
    expect(transport.play).toHaveBeenCalledWith("song");
  });
});

describe("書き出しの長さ", () => {
  const lengths: number[] = [];
  afterEach(() => vi.unstubAllGlobals());

  const arranged: Song = {
    ...EXAMPLE_SONG,
    tempo: 120,
    otherPatterns: [{ id: "B", name: "", bars: 4, drums: [], melody: [], bass: [] }],
    arrangement: ["A", "B", "A"],
  };

  it("並びが2つ以上なら曲全体を1回、1つなら今のパターンをくり返す", () => {
    expect(exportSections(arranged, 2).map((p) => p.id)).toEqual(["A", "B", "A"]);
    expect(exportSections(EXAMPLE_SONG, 2).map((p) => p.id)).toEqual(["A", "A"]);
  });

  it("音の長さは、並びの合計に余韻を足したもの", async () => {
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        constructor(_channels: number, length: number) {
          lengths.push(length);
          throw new Error("長さだけを調べる");
        }
      },
    );
    await expect(renderSong(arranged, 2)).rejects.toThrow("長さだけ");
    // テンポ120の8小節は16秒
    expect(lengths).toEqual([Math.ceil((PRE_ROLL_SEC + 16 + TAIL_SEC) * 44100)]);
  });

  it("長すぎる曲は断る", async () => {
    const long: Song = { ...EXAMPLE_SONG, tempo: 40, bars: 8, arrangement: Array(32).fill("A") };
    expect(MAX_EXPORT_SEC).toBe(600);
    await expect(renderSong(long)).rejects.toThrow("10分まで");
  });
});
