import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, MELODY_SOUNDS, type Song } from "../core/song";
import { createEngine } from "./engine";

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
  createDynamicsCompressor = fakeNode;
  createStereoPanner = fakeNode;
  createConvolver = fakeNode;
  createDelay = fakeNode;
  createOscillator = () => Object.assign(fakeSource(), { setPeriodicWave() {} });
  createPeriodicWave = () => ({});
  createBufferSource = fakeSource;
  createBuffer = () => ({ getChannelData: () => new Float32Array(1), copyToChannel() {} });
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
    const engine = createEngine(() => ({ ...EXAMPLE_SONG, drums: [], melodySound }));
    await engine.play();
    const release = engine.noteOn("C4");
    release();
    // ベルだけは音源を2つ使う
    expect(sources).toHaveLength(melodySound === "bell" ? 4 : 2);
    expect(sources.every((source) => source.stoppedAt > 0)).toBe(true);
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
    drums: [],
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
});

describe("再生中に曲が変わる", () => {
  // テンポ120では、1ステップが0.125秒。再生は0.05秒後から。
  const base: Song = {
    ...EXAMPLE_SONG,
    tempo: 120,
    drums: [],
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
    const { engine, change } = await start({ ...base, drums: [{ sound: "kick", step: 0 }] });
    change({ drums: [], melody: [] });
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
