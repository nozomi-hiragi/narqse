import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, MELODY_SOUNDS } from "../core/song";
import { createEngine } from "./engine";

/** 予約された音源の開始と停止の時刻だけを記録する、最小の偽物。 */
let sources: { startedAt: number; stoppedAt: number }[];
let resumeWorks: boolean;

function fakeNode() {
  const param = {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  };
  return {
    gain: param,
    frequency: param,
    pan: param,
    delayTime: param,
    connect: (to: unknown) => to,
    disconnect() {},
    addEventListener() {},
  };
}

function fakeSource() {
  const record = { startedAt: Number.NaN, stoppedAt: Number.NaN };
  sources.push(record);
  return Object.assign(fakeNode(), {
    start: (time: number) => void (record.startedAt = time),
    stop: (time: number) => void (record.stoppedAt = time),
  });
}

class FakeAudioContext {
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
