import { BEATS_PER_BAR, STEPS_PER_BEAT, songSteps, type Song } from "../core/song";
import { CommandError, type Engine } from "../core/types";
import { createMixer, type Mixer } from "./graph";
import { audiblePosition, audibleStep, dropPassed, planSteps, stepSeconds, TICK_MS, type ScheduledStep } from "./timing";
import { holdNote, playClick, playDrum, playNote, playRecording, toAudioBuffer, type Voice } from "./voices";
import { recordingLibrary, type RecordedAudio } from "../storage/recordings";

const RESUME_TIMEOUT_MS = 1000;
const START_DELAY_SEC = 0.05;
const FADE_SEC = 0.03;

interface Graph extends Mixer {
  ctx: AudioContext;
}

/**
 * 再生1回分。停止のたびに出口ごと捨てるので、
 * 前の回の予約済みの音が、次の再生に混ざらない。
 */
interface Session {
  drums: GainNode;
  melody: GainNode;
  recording: GainNode;
  /** 鳴らしている録音。次の周の頭で切る。 */
  voice?: { id: string; player: ReturnType<typeof playRecording> };
  /** 録音中の1周。テンポを固定し、1周で予約をやめ、前の録音は鳴らさない。 */
  take?: { tempo: number; end: number };
  sources: Set<AudioScheduledSourceNode>;
  cursor: ScheduledStep;
  queue: ScheduledStep[];
  timer: ReturnType<typeof setInterval> | undefined;
}

/** 録音の1周分の時刻（どれも AudioContext の秒）。 */
export interface Take {
  ctx: AudioContext;
  countStart: number;
  songStart: number;
  tempo: number;
  loopSeconds: number;
}

/** 録音に使う分を足した再生機能。 */
export interface TakeEngine extends Engine {
  /** 利用者の操作の中で呼び、音を出せる状態にしておく。 */
  unlock(): AudioContext;
  /** 1小節のカウントのあと、曲を先頭から1周だけ鳴らす。 */
  startTake(): Promise<Take>;
}

export function createEngine(
  getSong: () => Song,
  getRecording: (id: string) => RecordedAudio | undefined = (id) => recordingLibrary.peek(id),
): TakeEngine {
  const buffers = new WeakMap<RecordedAudio, AudioBuffer>();
  let graph: Graph | undefined;
  let session: Session | undefined;
  /** resumeを待っている再生。連打はこれを共有し、stop()で捨てる。 */
  let pending: Promise<void> | undefined;
  /** stop()のたびに増やし、待っている間に止められたことを知る。 */
  let generation = 0;
  const listeners = new Set<() => void>();

  const notify = () => listeners.forEach((listener) => listener());

  function getGraph(): Graph {
    if (graph) return graph;
    const ctx = new AudioContext();
    graph = { ctx, ...createMixer(ctx, getSong().volumes) };
    return graph;
  }

  /** runningになればtrue。操作前だとresume()は終わらないことがあるので、時間で打ち切る。 */
  async function resume(ctx: AudioContext): Promise<boolean> {
    if (ctx.state === "running") return true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, RESUME_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(timeout);
    return (ctx.state as AudioContextState) === "running";
  }

  function track(target: Session, voice: Voice): void {
    for (const source of voice) {
      target.sources.add(source);
      source.addEventListener("ended", () => target.sources.delete(source));
    }
  }

  function scheduleRecording(ctx: AudioContext, current: Session, song: Song, time: number): void {
    current.voice?.player.endAt(time);
    current.voice = undefined;
    const audio = song.recording && getRecording(song.recording.id);
    if (!audio) return;
    let buffer = buffers.get(audio);
    if (!buffer) buffers.set(audio, (buffer = toAudioBuffer(ctx, audio)));
    const player = playRecording(ctx, current.recording, buffer, time);
    current.voice = { id: song.recording!.id, player };
    track(current, [player.source]);
  }

  function tick(ctx: AudioContext, current: Session): void {
    const song = getSong();
    const { take } = current;
    const tempo = take?.tempo ?? song.tempo;
    const { steps, next } = planSteps(current.cursor, ctx.currentTime, tempo, songSteps(song));
    current.cursor = next;
    for (const { step, time } of steps) {
      // 浮動小数の誤差で2周目の頭が混ざらないように、半ステップの余裕を取る。
      if (take && time > take.end - stepSeconds(tempo) / 2) break;
      if (step === 0 && !take) scheduleRecording(ctx, current, song, time);
      for (const hit of song.drums) {
        if (hit.step === step) track(current, playDrum(ctx, current.drums, hit.sound, time));
      }
      for (const note of song.melody) {
        if (note.start !== step) continue;
        const seconds = note.length * stepSeconds(tempo);
        track(current, playNote(ctx, current.melody, note.pitch, time, seconds, song.melodySound));
      }
      current.queue.push({ step, time });
    }
    dropPassed(current.queue, audibleTime(ctx));
  }

  /** 今スピーカーから出ている音の時刻。出力の遅れの分だけ過去。 */
  function audibleTime(ctx: AudioContext): number {
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  function start(
    { ctx, drums, melody, recording }: Graph,
    time = ctx.currentTime + START_DELAY_SEC,
    take?: Session["take"],
  ): Session {
    const bus = (out: AudioNode) => {
      const node = ctx.createGain();
      node.connect(out);
      return node;
    };
    const current: Session = {
      drums: bus(drums),
      melody: bus(melody),
      recording: bus(recording),
      take,
      sources: new Set(),
      cursor: { step: 0, time },
      queue: [],
      timer: undefined,
    };
    session = current;
    tick(ctx, current);
    current.timer = setInterval(() => tick(ctx, current), TICK_MS);
    notify();
    return current;
  }

  async function startTake(): Promise<Take> {
    stop();
    const target = getGraph();
    const { ctx, master } = target;
    const startedAt = generation;
    const running = await resume(ctx);
    if (startedAt !== generation) throw new CommandError("停止したので録音をやめました");
    if (!running) throw new CommandError("画面を一度クリックしてから録音してください");
    // 待っている間に再生が始まっていたら止める。
    stop();

    const song = getSong();
    const beat = stepSeconds(song.tempo) * STEPS_PER_BEAT;
    const countStart = ctx.currentTime + 0.1;
    const songStart = countStart + beat * BEATS_PER_BAR;
    const loopSeconds = songSteps(song) * stepSeconds(song.tempo);
    const current = start(target, songStart, { tempo: song.tempo, end: songStart + loopSeconds });
    for (let i = 0; i < BEATS_PER_BAR; i++) {
      // クリックは全体の音量だけに従う。停止で一緒に消えるように覚えておく。
      track(current, playClick(ctx, master, countStart + i * beat, i === 0));
    }
    return { ctx, countStart, songStart, tempo: song.tempo, loopSeconds };
  }

  function play(): Promise<void> {
    if (pending) return pending;
    const target = getGraph();
    if (session && target.ctx.state === "running") return Promise.resolve();

    const startedAt = generation;
    // resume()は操作の扱いが切れないうちに呼ぶ必要があるので、ここまでに await を挟まない。
    const attempt = resume(target.ctx)
      .then((running) => {
        if (startedAt !== generation) return;
        if (!running) throw new CommandError("画面を一度クリックしてから再生してください");
        if (!session) start(target);
      })
      .finally(() => {
        if (pending === attempt) pending = undefined;
      });
    pending = attempt;
    return attempt;
  }

  function stop(): void {
    generation++;
    pending = undefined;
    if (!session || !graph) return;
    const { drums, melody, recording, sources, timer } = session;
    session = undefined;
    clearInterval(timer);

    const now = graph.ctx.currentTime;
    for (const bus of [drums, melody, recording]) {
      bus.gain.setValueAtTime(1, now);
      bus.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    }
    // 開始前の時刻でstopした音源は鳴らないので、予約済みの音もこれで消える。
    for (const source of sources) source.stop(now + FADE_SEC);
    setTimeout(() => {
      drums.disconnect();
      melody.disconnect();
      recording.disconnect();
    }, 200);
    notify();
  }

  function preview(sound: (target: Graph, time: number) => void): void {
    if (session) return;
    const target = getGraph();
    const requestedAt = Date.now();
    void resume(target.ctx).then((running) => {
      // 長く待たされた試聴は、今さら鳴らさない。
      if (!running || session || Date.now() - requestedAt >= RESUME_TIMEOUT_MS) return;
      sound(target, target.ctx.currentTime + 0.01);
    });
  }

  return {
    play,
    stop,
    startTake,
    unlock() {
      const { ctx } = getGraph();
      void resume(ctx);
      return ctx;
    },
    isPlaying: () => session !== undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    currentStep() {
      return session && graph ? audibleStep(session.queue, audibleTime(graph.ctx)) : null;
    },
    previewDrum(sound) {
      preview(({ ctx, drums }, time) => void playDrum(ctx, drums, sound, time));
    },
    previewNote(pitch) {
      preview(({ ctx, melody }, time) => void playNote(ctx, melody, pitch, time, 0.3, getSong().melodySound));
    },
    noteOn(pitch) {
      const { ctx, melody } = getGraph();
      let release: (() => void) | undefined;
      let released = false;
      const begin = () => {
        if (!released) release = holdNote(ctx, melody, pitch, getSong().melodySound);
      };
      // 鍵盤の遅れを増やさないよう、動いているときは待たずに鳴らす。
      if (ctx.state === "running") begin();
      else void resume(ctx).then((running) => running && begin());
      return () => {
        released = true;
        release?.();
      };
    },
    position() {
      if (!session || !graph) return null;
      return audiblePosition(session.queue, audibleTime(graph.ctx), session.take?.tempo ?? getSong().tempo);
    },
    songChanged(song) {
      if (!graph) return;
      const { ctx, master, drums, melody, recording } = graph;
      // 外した・取り替えた録音は、周の終わりを待たずに止める。
      if (session?.voice && session.voice.id !== song.recording?.id) {
        session.voice.player.endAt(ctx.currentTime + FADE_SEC);
        session.voice = undefined;
      }
      const set = (node: GainNode, volume: number) =>
        node.gain.setTargetAtTime(volume / 100, ctx.currentTime, 0.02);
      set(master, song.volumes.master);
      set(drums, song.volumes.drums);
      set(melody, song.volumes.melody);
      set(recording, song.volumes.recording);
    },
  };
}
