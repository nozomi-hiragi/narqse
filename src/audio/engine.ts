import { songSteps, type Song } from "../core/song";
import { CommandError, type Engine } from "../core/types";
import { createMixer, type Mixer } from "./graph";
import { audiblePosition, audibleStep, dropPassed, planSteps, stepSeconds, TICK_MS, type ScheduledStep } from "./timing";
import { holdNote, playDrum, playNote, type Voice } from "./voices";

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
  sources: Set<AudioScheduledSourceNode>;
  cursor: ScheduledStep;
  queue: ScheduledStep[];
  timer: ReturnType<typeof setInterval> | undefined;
}

export function createEngine(getSong: () => Song): Engine {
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

  function tick(ctx: AudioContext, current: Session): void {
    const song = getSong();
    const { steps, next } = planSteps(current.cursor, ctx.currentTime, song.tempo, songSteps(song));
    current.cursor = next;
    for (const { step, time } of steps) {
      for (const hit of song.drums) {
        if (hit.step === step) track(current, playDrum(ctx, current.drums, hit.sound, time));
      }
      for (const note of song.melody) {
        if (note.start !== step) continue;
        const seconds = note.length * stepSeconds(song.tempo);
        track(current, playNote(ctx, current.melody, note.pitch, time, seconds));
      }
      current.queue.push({ step, time });
    }
    dropPassed(current.queue, audibleTime(ctx));
  }

  /** 今スピーカーから出ている音の時刻。出力の遅れの分だけ過去。 */
  function audibleTime(ctx: AudioContext): number {
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  function start({ ctx, drums, melody }: Graph): void {
    const bus = (out: AudioNode) => {
      const node = ctx.createGain();
      node.connect(out);
      return node;
    };
    const current: Session = {
      drums: bus(drums),
      melody: bus(melody),
      sources: new Set(),
      cursor: { step: 0, time: ctx.currentTime + START_DELAY_SEC },
      queue: [],
      timer: undefined,
    };
    session = current;
    tick(ctx, current);
    current.timer = setInterval(() => tick(ctx, current), TICK_MS);
    notify();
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
    const { drums, melody, sources, timer } = session;
    session = undefined;
    clearInterval(timer);

    const now = graph.ctx.currentTime;
    for (const bus of [drums, melody]) {
      bus.gain.setValueAtTime(1, now);
      bus.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    }
    // 開始前の時刻でstopした音源は鳴らないので、予約済みの音もこれで消える。
    for (const source of sources) source.stop(now + FADE_SEC);
    setTimeout(() => {
      drums.disconnect();
      melody.disconnect();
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
      preview(({ ctx, melody }, time) => void playNote(ctx, melody, pitch, time, 0.3));
    },
    noteOn(pitch) {
      const { ctx, melody } = getGraph();
      let release: (() => void) | undefined;
      let released = false;
      const begin = () => {
        if (!released) release = holdNote(ctx, melody, pitch);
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
      return audiblePosition(session.queue, audibleTime(graph.ctx), getSong().tempo);
    },
    songChanged(song) {
      if (!graph) return;
      const { ctx, master, drums, melody } = graph;
      const set = (node: GainNode, volume: number) =>
        node.gain.setTargetAtTime(volume / 100, ctx.currentTime, 0.02);
      set(master, song.volumes.master);
      set(drums, song.volumes.drums);
      set(melody, song.volumes.melody);
    },
  };
}
