import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, MELODY_SOUNDS, type DrumSound, type Song } from "../core/song";
import { MAX_BEND, NEUTRAL_BENDER } from "../core/types";
import { createEngine } from "./engine";
import { LEVEL_COUNT } from "./levels";

/** 予約された音源の開始と停止の時刻だけを記録する、最小の偽物。 */
let sources: { startedAt: number; stoppedAt: number; node?: ReturnType<typeof fakeNode> }[];
let context: FakeAudioContext;
let resumeWorks: boolean;

function fakeNode() {
  const param = {
    value: 0,
    /** 直線で下げる予定の、終わりの値と時刻。 */
    ramp: undefined as { value: number; time: number } | undefined,
    setValueAtTime() {},
    linearRampToValueAtTime(value: number, time: number) {
      this.ramp = { value, time };
    },
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  };
  return {
    /** つないだ先。 */
    to: undefined as unknown,
    gain: param,
    frequency: param,
    pan: param,
    delayTime: param,
    detune: param,
    Q: param,
    connect(to: unknown) {
      this.to = to;
      return to;
    },
    disconnect() {},
    addEventListener() {},
  };
}

function fakeSource() {
  const record: (typeof sources)[number] = { startedAt: Number.NaN, stoppedAt: Number.NaN };
  sources.push(record);
  const node = Object.assign(fakeNode(), {
    start: (time: number) => void (record.startedAt = time),
    stop: (time: number) => void (record.stoppedAt = time),
  });
  record.node = node;
  return node;
}

/** 音源からたどって、直線で下げる予定があるGainの予定を返す。 */
function rampOf(node: ReturnType<typeof fakeNode> | undefined) {
  // 包絡にも予定があるので、出口に近い方を採る。
  let ramp: ReturnType<typeof fakeNode>["gain"]["ramp"];
  // ミキサーの中は輪になっているので、音源→フィルタ→包絡→専用の出口まででやめる。
  for (let hop = 0; hop < 4 && node?.gain; hop++, node = node.to as typeof node) ramp = node.gain.ramp ?? ramp;
  return ramp;
}

class FakeAudioContext {
  constructor() {
    context = this;
  }
  state = "suspended";
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  resume = () =>
    resumeWorks
      ? Promise.resolve().then(() => void (this.state = "running"))
      : new Promise<void>(() => {});
  createGain = fakeNode;
  createBiquadFilter = fakeNode;
  createStereoPanner = fakeNode;
  createConvolver = fakeNode;
  createDelay = fakeNode;
  createWaveShaper = fakeNode;
  createChannelMerger = fakeNode;
  createOscillator = () => Object.assign(fakeSource(), { setPeriodicWave() {} });
  createPeriodicWave = () => ({});
  createBufferSource = () => Object.assign(fakeSource(), { playbackRate: { value: 1 } });
  /** 高さのずれの元。音ではないので sources には数えない。 */
  position = 0;
  createConstantSource = () => ({
    ...fakeNode(),
    offset: { value: 0, setTargetAtTime: (value: number) => void (this.position = value) },
    start() {},
  });
  createBuffer = () => ({ sampleRate: 44100, getChannelData: () => new Float32Array(1), copyToChannel() {} });
}

beforeEach(() => {
  sources = [];
  resumeWorks = true;
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** 1ステップ目で鳴る数（見本の曲は kick、hihat、E4）。 */
const FIRST_STEP_SOUNDS = 3;

describe("createEngine", () => {
  it("play()を連打しても二重に鳴らない", async () => {
    const engine = createEngine(() => EXAMPLE_SONG);
    await Promise.all([engine.play(), engine.play()]);
    await engine.play();
    expect(engine.isPlaying()).toBe(true);
    expect(sources).toHaveLength(FIRST_STEP_SOUNDS);
    engine.stop();
  });

  it.each(MELODY_SOUNDS)("音色 %s でも再生と鍵盤の音が鳴り、止められる", async (melodySound) => {
    const engine = createEngine(() => ({ ...EXAMPLE_SONG, drums: {}, melodySound }));
    await engine.play();
    const scheduled = sources.length;
    const release = engine.noteOn("C4");
    release();
    // 1音あたりの音源は1〜4（音色の層とビブラート）
    for (const count of [scheduled, sources.length - scheduled]) {
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(4);
    }
    expect(sources.every((source) => source.stoppedAt > 0)).toBe(true);
    engine.stop();
  });

  it("ベンダーは、弾いた音だけを変える", async () => {
    const engine = createEngine(() => ({ ...EXAMPLE_SONG, drums: {}, melodySound: "piano" }));
    engine.setBender(null);
    await engine.play();
    engine.setBender({ ...NEUTRAL_BENDER, pitch: -MAX_BEND / 2 });
    expect(context.position).toBe(-0.5);
    const scheduled = sources.length;
    // 折り返しを防ぐ段の分だけ、一緒に鳴らす音源が増える
    engine.noteOn("C4")();
    expect(sources.length - scheduled).toBe(1 + LEVEL_COUNT);
    expect(sources.every((source) => source.stoppedAt > 0)).toBe(true);
    // 曲の音は、1音が1つの音源のまま
    expect(scheduled).toBe(1);

    engine.setBender(null);
    expect(context.position).toBe(0);
    engine.noteOn("C4")();
    expect(sources.length - scheduled).toBe(2 + LEVEL_COUNT);
    engine.stop();
  });

  it("resumeを待つ間にstop()したら始めない", async () => {
    const engine = createEngine(() => EXAMPLE_SONG);
    const playing = engine.play();
    engine.stop();
    await playing;
    expect(engine.isPlaying()).toBe(false);
    expect(sources).toHaveLength(0);
  });

  it("待つ間に止めてすぐ再生しても1回分だけ鳴る", async () => {
    const engine = createEngine(() => EXAMPLE_SONG);
    const first = engine.play();
    engine.stop();
    await Promise.all([first, engine.play()]);
    expect(sources).toHaveLength(FIRST_STEP_SOUNDS);
    engine.stop();
  });

  it("停止で予約済みの音を止める", async () => {
    const engine = createEngine(() => EXAMPLE_SONG);
    await engine.play();
    engine.stop();
    expect(sources.every((source) => source.stoppedAt <= 0.03)).toBe(true);
    expect(engine.currentStep()).toBeNull();
  });

  it("runningにならなければ約1秒でCommandError", async () => {
    resumeWorks = false;
    const engine = createEngine(() => EXAMPLE_SONG);
    const result = expect(engine.play()).rejects.toMatchObject({
      name: "CommandError",
      message: "画面を一度クリックしてから再生してください",
    });
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    expect(engine.isPlaying()).toBe(false);
  });
});

describe("録音の再生と録音の1周", () => {
  const song = {
    ...EXAMPLE_SONG,
    drums: {},
    melody: [],
    recording: { id: "a", durationSec: 1, tempo: 110 },
  };
  const audio = { sampleRate: 100, samples: new Float32Array(100) };

  it("周の頭で録音を鳴らす", async () => {
    const engine = createEngine(() => song, () => audio);
    await engine.play();
    expect(sources).toHaveLength(1);
    engine.stop();
  });

  it("録音の1周では、カウントだけを予約して前の録音は鳴らさない", async () => {
    const engine = createEngine(() => song, () => audio);
    const take = await engine.startTake();
    expect(take.songStart - take.countStart).toBeCloseTo((60 / 110) * 4);
    expect(take.loopSeconds).toBeCloseTo((60 / 110) * 8);
    expect(sources).toHaveLength(4);
    engine.stop();
  });

  it("曲もカウントも鳴らさない1周でも、位置は進む", async () => {
    const engine = createEngine(() => EXAMPLE_SONG);
    const take = await engine.startTake({ song: false, count: false });
    context.currentTime = take.songStart;
    await vi.advanceTimersByTimeAsync(25);
    context.currentTime = take.songStart + 0.05;
    expect(sources).toHaveLength(0);
    expect(engine.position()).toBeGreaterThan(0);
    expect(engine.currentStep()).not.toBeNull();
    engine.stop();
  });

  it("曲だけを鳴らさない1周は、カウントの4つだけを予約する", async () => {
    const engine = createEngine(() => EXAMPLE_SONG);
    const take = await engine.startTake({ song: false });
    context.currentTime = take.songStart;
    await vi.advanceTimersByTimeAsync(25);
    expect(sources).toHaveLength(4);
    engine.stop();
  });
});

describe("再生中に曲が変わる", () => {
  // テンポ120では、1ステップが0.125秒。再生は0.05秒後から。
  const base: Song = {
    ...EXAMPLE_SONG,
    tempo: 120,
    drums: {},
    melody: [{ pitch: "C4", start: 0, length: 16 }],
    melodySound: "organ",
  };

  async function start(initial: Song = base) {
    let song = initial;
    const engine = createEngine(() => song);
    await engine.play();
    return {
      engine,
      change(next: Partial<Song>) {
        song = { ...song, ...next };
        engine.songChanged(song);
      },
    };
  }

  it("鳴っている音符を消すと、短くフェードして止める", async () => {
    const { engine, change } = await start();
    context.currentTime = 0.5;
    change({ melody: [] });
    expect(sources[0]!.stoppedAt).toBeCloseTo(0.53);
    expect(rampOf(sources[0]!.node)).toEqual({ value: 0, time: expect.closeTo(0.53) });
    engine.stop();
  });

  it.each(["piano", "bell"] as const)("%s の余韻の間に消しても止める", async (melodySound) => {
    const { engine, change } = await start({ ...base, melodySound });
    context.currentTime = 2.1; // 音符の終わり（2.05秒）のあと
    change({ melody: [] });
    expect(sources.every((source) => source.stoppedAt <= 2.13 + 1e-9)).toBe(true);
    engine.stop();
  });

  it("予約ずみでまだ鳴っていないドラムと音符は、消すと鳴らない", async () => {
    const { engine, change } = await start({ ...base, drums: { r1: [0] } });
    change({ drums: {}, melody: [] });
    expect(sources).toHaveLength(2);
    expect(sources.every((source) => source.stoppedAt < source.startedAt)).toBe(true);
    engine.stop();
  });

  it("関係のない変更では止め直さない", async () => {
    const { engine, change } = await start();
    const before = sources[0]!.stoppedAt;
    context.currentTime = 0.5;
    change({ volumes: { ...base.volumes, master: 10 } });
    expect(sources[0]!.stoppedAt).toBe(before);
    engine.stop();
  });

  it("テンポを上げると、鳴っている音の終わりを早める", async () => {
    const { engine, change } = await start();
    context.currentTime = 0.5;
    await vi.advanceTimersByTimeAsync(25);
    change({ tempo: 240 });
    // 元の終わりは2.05秒。予約ずみの位置より後ろが半分の長さになる。
    expect(sources[0]!.stoppedAt).toBeLessThan(1.5);
    expect(sources[0]!.stoppedAt).toBeGreaterThan(0.5);
    engine.stop();
  });

  it("音符を短くすると、新しい終わりで止める", async () => {
    const { engine, change } = await start();
    context.currentTime = 0.5;
    change({ melody: [{ pitch: "C4", start: 0, length: 8 }] });
    expect(sources[0]!.stoppedAt).toBeCloseTo(1.05);
    engine.stop();
  });

  it("録音のカウント中の位置は負の数、普段の鳴り始め前は0", async () => {
    const engine = createEngine(() => base);
    await engine.play();
    expect(engine.position()).toBe(0);
    engine.stop();
    const take = await engine.startTake();
    context.currentTime = take.songStart - 1;
    expect(engine.position()).toBeCloseTo(-8);
    context.currentTime = take.songStart;
    await vi.advanceTimersByTimeAsync(25);
    expect(engine.position()).toBeGreaterThanOrEqual(0);
    engine.stop();
  });
});

describe("ベースの列", () => {
  // 同じ高さ・同じ開始の音を両方の列に置く。ベースは1オクターブ低いので、周波数で見分ける。
  const note = { pitch: "C4", start: 0, length: 16 } as const;
  const song: Song = {
    ...EXAMPLE_SONG,
    tempo: 120,
    drums: {},
    melody: [note],
    bass: [note],
    melodySound: "organ",
    bassSound: "bass",
  };
  const isBass = (source: (typeof sources)[number]) => source.node!.frequency.value < 200;

  async function start(initial: Song = song) {
    let current = initial;
    const engine = createEngine(() => current);
    await engine.play();
    return {
      engine,
      change(next: Partial<Song>) {
        current = { ...current, ...next };
        engine.songChanged(current);
      },
    };
  }

  it("ベースの音符も鳴り、停止で止まる", async () => {
    const { engine } = await start();
    expect(sources.map(isBass)).toEqual([false, true]);
    engine.stop();
    expect(sources.every((source) => source.stoppedAt <= 0.03)).toBe(true);
  });

  it.each(["bass", "melody"] as const)("再生中に %s だけ消すと、もう片方は止まらない", async (part) => {
    const { engine, change } = await start();
    const removed = sources.find((source) => isBass(source) === (part === "bass"))!;
    const kept = sources.find((source) => source !== removed)!;
    const before = kept.stoppedAt;
    context.currentTime = 0.5;
    change({ [part]: [] });
    expect(removed.stoppedAt).toBeCloseTo(0.53);
    expect(kept.stoppedAt).toBe(before);
    expect(rampOf(kept.node)).not.toEqual({ value: 0, time: expect.closeTo(0.53) });
    engine.stop();
  });

  it("まだ鳴っていないベースの長さを変えると、ベースのまま予約し直す", async () => {
    const { engine, change } = await start({ ...song, melody: [] });
    change({ bass: [{ ...note, length: 8 }] });
    expect(sources).toHaveLength(2);
    expect(sources[0]!.stoppedAt).toBeLessThan(sources[0]!.startedAt);
    expect(isBass(sources[1]!)).toBe(true);
    expect(sources[1]!.stoppedAt).toBeCloseTo(1.06);
    engine.stop();
  });

  it("noteOnにベースを指定すると、ベースの音色で鳴って止まる", async () => {
    const { engine } = await start({ ...song, chords: [], melody: [], bass: [] });
    const release = engine.noteOn("C4", "bass");
    expect(sources).toHaveLength(1);
    expect(isBass(sources[0]!)).toBe(true);
    release();
    expect(sources[0]!.stoppedAt).toBeGreaterThan(0);
    engine.stop();
  });
});

describe("並びの通し再生", () => {
  // テンポ120では、2小節が4秒、4小節が8秒。再生は0.05秒後から。
  const base: Song = {
    ...EXAMPLE_SONG,
    tempo: 120,
    drums: { r1: [0] },
    melody: [],
    otherPatterns: [{ id: "B", name: "", bars: 4, drums: { r1: [0] }, keys: EXAMPLE_SONG.keys, chords: [], melody: [], bass: [] }],
    arrangement: ["A", "B", "A"],
  };

  async function start(initial: Song = base, recording?: { sampleRate: number; samples: Float32Array<ArrayBuffer> }) {
    let song = initial;
    const engine = createEngine(() => song, () => recording);
    await engine.play("song");
    return {
      engine,
      change(next: Partial<Song>) {
        song = { ...song, ...next };
        engine.songChanged(song);
      },
    };
  }

  async function run(until: number) {
    while (context.currentTime < until) {
      context.currentTime += 0.025;
      await vi.advanceTimersByTimeAsync(25);
    }
  }

  const times = () => sources.map((source) => Math.round(source.startedAt * 1000) / 1000);

  it("長さの違うパターンを、隙間なく順に鳴らして頭に戻る", async () => {
    const { engine } = await start();
    await run(20.1);
    expect(times()).toEqual([0.05, 4.05, 12.05, 16.05, 20.05]);
    engine.stop();
  });

  it("テンポを変えても、次の境目がつながる", async () => {
    const { engine, change } = await start();
    await run(2);
    change({ tempo: 240 });
    await run(9);
    // 約2.2秒より先が倍の速さになる
    expect(times()[1]).toBeGreaterThan(2.9);
    expect(times()[1]).toBeLessThan(3.2);
    expect(times()[2]! - times()[1]!).toBeCloseTo(4);
    engine.stop();
  });

  it("開いているパターンが鳴っている間だけ位置を返し、並びの位置も分かる", async () => {
    const { engine } = await start();
    await run(1);
    expect(engine.playingEntry()).toBe(0);
    expect(engine.currentStep()).not.toBeNull();
    await run(5);
    expect(engine.playingEntry()).toBe(1);
    expect(engine.currentStep()).toBeNull();
    engine.stop();
  });

  it("途中で並びの前を足しても、鳴らしていたパターンを続ける", async () => {
    const { engine, change } = await start();
    await run(5);
    change({ arrangement: ["A", "A", "B", "A"] });
    await run(13);
    // Bは4.05秒から8秒間。その次はA
    expect(times()).toEqual([0.05, 4.05, 12.05]);
    expect(engine.playingEntry()).toBe(3);
    engine.stop();
  });

  it("鳴らしているパターンを消すと、予約ずみの音を止めて続ける", async () => {
    const { engine, change } = await start({ ...base, drums: {}, arrangement: ["B", "A"] });
    change({ otherPatterns: [], arrangement: ["A"] });
    expect(sources[0]!.stoppedAt).toBeLessThan(sources[0]!.startedAt);
    await run(5);
    expect(engine.isPlaying()).toBe(true);
    engine.stop();
  });

  it("開くパターンを変えても、通し再生の音は変わらない", async () => {
    const { engine, change } = await start();
    change({ patternId: "B", bars: 4, otherPatterns: [{ id: "A", name: "", bars: 2, drums: base.drums, keys: EXAMPLE_SONG.keys, chords: [], melody: [], bass: [] }] });
    await run(4.1);
    expect(times()).toEqual([0.05, 4.05]);
    expect(sources[0]!.stoppedAt).not.toBeLessThan(sources[0]!.startedAt);
    engine.stop();
  });

  it("録音は、録ったパターンの所だけで頭から鳴らす", async () => {
    const recording = { id: "r", durationSec: 1, tempo: 120, pattern: "B" as const };
    const audio = { sampleRate: 100, samples: new Float32Array(100) };
    const { engine } = await start({ ...base, drums: {}, otherPatterns: [{ ...base.otherPatterns[0]!, drums: {} }], recording }, audio);
    await run(13);
    expect(times()).toEqual([4.05]);
    engine.stop();
  });

  it("再生のしかたを変えると頭から鳴らし直し、録音中は変えられない", async () => {
    const { engine } = await start();
    await run(5);
    await engine.play("pattern");
    expect(engine.playMode()).toBe("pattern");
    expect(engine.playingEntry()).toBeNull();
    await engine.startTake();
    await expect(engine.play("song")).rejects.toThrow("録音中");
    engine.stop();
  });
});

describe("鳴らし始める所", () => {
  // テンポ120では、1ステップが0.125秒。再生は0.05秒後から。
  const base: Song = { ...EXAMPLE_SONG, tempo: 120, chords: [], bass: [], melody: [], drumRows: [{ id: "r1", sound: "kick", slot: 1 }], drums: { r1: [0, 8] } };
  const times = () => sources.map((source) => source.startedAt).filter((time) => !Number.isNaN(time));

  it("置いた所から鳴らし、止めるとそこへ戻る", async () => {
    const engine = createEngine(() => base);
    const listener = vi.fn();
    engine.subscribe(listener);
    engine.seek(6);
    expect(engine.startStep()).toBe(6);
    expect(listener).toHaveBeenCalledTimes(1);
    await engine.play();
    expect(engine.position()).toBe(6);
    while (context.currentTime < 0.19) {
      context.currentTime += 0.025;
      await vi.advanceTimersByTimeAsync(25);
    }
    expect(times()[0]).toBeCloseTo(0.05 + 2 * 0.125);
    expect(engine.currentStep()).toBe(7);
    engine.stop();
    expect(engine.startStep()).toBe(6);
  });

  it("stay で止めると、止めた所に残り、次はそこから続ける", async () => {
    const engine = createEngine(() => base);
    await engine.play();
    while (context.currentTime < 0.5) {
      context.currentTime += 0.025;
      await vi.advanceTimersByTimeAsync(25);
    }
    const heard = engine.currentStep();
    expect(heard).toBeGreaterThan(0);
    engine.stop({ stay: true });
    expect(engine.startStep()).toBe(heard);
    await engine.play();
    expect(engine.position()).toBe(heard);
    engine.stop();
  });

  it("通し再生も、止めたパターンの途中から続ける", async () => {
    const song: Song = {
      ...base, bars: 2, arrangement: ["A", "B"],
      otherPatterns: [{ id: "B", name: "", bars: 2, drums: {}, keys: EXAMPLE_SONG.keys, chords: [], melody: [], bass: [] }],
    };
    const engine = createEngine(() => song);
    await engine.play("song");
    while (context.currentTime < 5) {
      context.currentTime += 0.025;
      await vi.advanceTimersByTimeAsync(25);
    }
    expect(engine.playingEntry()).toBe(1);
    engine.stop({ stay: true });
    await engine.play();
    context.currentTime += 0.1;
    expect(engine.playingEntry()).toBe(1);
    engine.stop();
  });

  it("再生中に動かすと、止まらずにそこから鳴らし直す", async () => {
    const engine = createEngine(() => base);
    await engine.play();
    engine.seek(8);
    expect(engine.isPlaying()).toBe(true);
    expect(times().at(-1)).toBeCloseTo(0.05);
    expect(engine.position()).toBe(8);
    engine.stop();
  });

  it("途中から鳴らすと、その前から続いている音も残りの長さだけ鳴らす", async () => {
    const held: Song = { ...base, drums: {}, melody: [{ pitch: "C4", start: 0, length: 8 }] };
    const engine = createEngine(() => held);
    engine.seek(4);
    await engine.play();
    expect(times()[0]).toBeCloseTo(0.05);
    engine.stop();
    sources.length = 0;
    engine.seek(8);
    await engine.play();
    expect(times()).toEqual([]);
    engine.stop();
  });

  it("曲の外には置けず、録音中は動かせない", async () => {
    const engine = createEngine(() => base);
    engine.seek(9999);
    expect(engine.startStep()).toBe(base.bars * 16 - 1);
    expect(engine.canSeek()).toBe(true);
    await engine.startTake();
    expect(engine.canSeek()).toBe(false);
    engine.seek(3);
    expect(engine.startStep()).toBe(base.bars * 16 - 1);
    expect(engine.position()).toBeLessThan(0);
    engine.stop();
    expect(engine.canSeek()).toBe(true);
  });
});

describe("ハイハットの止め合い", () => {
  // テンポ120では、1ステップが0.125秒。再生は0.05秒後から。
  const base: Song = { ...EXAMPLE_SONG, tempo: 120, melody: [], drums: {} };

  async function start(hits: { sound: DrumSound; step: number }[]) {
    // 1打ごとに行を分ける
    const drumRows = hits.map(({ sound }, i) => ({ id: `r${i + 1}`, sound, slot: 1 as const }));
    const drums = Object.fromEntries(hits.map(({ step }, i) => [`r${i + 1}`, [step]]));
    const engine = createEngine(() => ({ ...base, drumRows, drums }));
    await engine.play();
    return engine;
  }

  async function run(until: number) {
    while (context.currentTime < until) {
      context.currentTime += 0.025;
      await vi.advanceTimersByTimeAsync(25);
    }
  }

  it("次の閉じたハイハットで、開いた音を短くフェードして止める", async () => {
    const engine = await start([{ sound: "openhat", step: 0 }, { sound: "hihat", step: 2 }]);
    await run(0.4);
    expect(sources[0]!.stoppedAt).toBeCloseTo(0.315);
    expect(rampOf(sources[0]!.node)).toEqual({ value: 0, time: expect.closeTo(0.315) });
    engine.stop();
  });

  it("周をまたいでも、次の開いた音で止める", async () => {
    const engine = await start([{ sound: "openhat", step: 31 }, { sound: "openhat", step: 1 }]);
    await run(4.2);
    // 31ステップ目は3.925秒、次の周の1ステップ目は4.175秒
    expect(sources[1]!.startedAt).toBeCloseTo(3.925);
    expect(sources[1]!.stoppedAt).toBeCloseTo(4.19);
    expect(sources[2]!.stoppedAt).toBeGreaterThan(sources[2]!.startedAt + 0.5);
    engine.stop();
  });

  it("同じ時刻に両方あるときは、開いた音を鳴らし続ける", async () => {
    const engine = await start([{ sound: "hihat", step: 0 }, { sound: "openhat", step: 0 }]);
    expect(sources[1]!.stoppedAt).toBeCloseTo(0.9);
    expect(rampOf(sources[1]!.node)).toBeUndefined();
    engine.stop();
  });

  it("叩いた閉じた音は、鳴っている開いた音を止め、予約してある先の音は止めない", async () => {
    const engine = await start([{ sound: "openhat", step: 4 }]);
    engine.hitDrum("openhat");
    await run(0.5);
    const [hit, scheduled] = sources;
    expect(scheduled!.startedAt).toBeCloseTo(0.55);
    const before = scheduled!.stoppedAt;
    engine.hitDrum("hihat");
    expect(hit!.stoppedAt).toBeCloseTo(context.currentTime + 0.015);
    expect(scheduled!.stoppedAt).toBe(before);
    engine.stop();
  });
});
