import {
  BEATS_PER_BAR, patternSteps, PITCHED_PARTS, STEPS_PER_BEAT, songSteps,
  type Note, type NotePart, type Pattern, type PatternId, type Pitch, type PitchedPart, type Song,
} from "../core/song";
import { chordLaneNotes } from "../core/chordLane";
import { drumHits, firstSlot, kitForSound, type DrumHit } from "../core/drumRows";
import { effectiveMode, patternOf, selectedPattern } from "../core/patterns";
import { CommandError, type Engine, type PlayMode } from "../core/types";
import { createBender, type Bender } from "./bender";
import { createMixer, type Mixer } from "./graph";
import { audiblePosition, audibleStep, dropPassed, planSongSteps, stepSeconds, TICK_MS, type SongPosition } from "./timing";
import { createDrums, holdNote, noteTail, playClick, playNote, playRecording, prepareSounds, toAudioBuffer, type Voice } from "./voices";
import { recordingLibrary, type RecordedAudio } from "../storage/recordings";
import { warmSounds } from "./warm";

const RESUME_TIMEOUT_MS = 1000;
const START_DELAY_SEC = 0.05;
const FADE_SEC = 0.03;

/** その列の音色。 */
const soundOf = (song: Song, part: PitchedPart) => (part === "bass" ? song.bassSound : song.melodySound);

/** その段で鳴らす音符。 */
const sounding = (pattern: Pattern, part: PitchedPart) => (part === "chords" ? chordLaneNotes(pattern) : pattern[part]);

/**
 * 予約したドラム1打か音符1つ。曲から消えたら止められるように覚えておく。
 * 音色の包絡には触らず、専用の out の音量を下げて止める（プチッと鳴らない）。
 */
type Scheduled = {
  out: GainNode;
  sources: Voice;
  /** 鳴り始める時刻。 */
  time: number;
  /** どのパターンの音か。 */
  pattern: PatternId;
  /** 止めるためのフェードを始める時刻。予定がなければInfinity。 */
  fadeStart: number;
} & (
  | { hit: DrumHit; note?: undefined; part?: undefined }
  /** end は音符の終わりの時刻。余韻（tail秒）は含まない。stopAt は音が消える時刻。 */
  | { note: Note; part: PitchedPart; end: number; tail: number; stopAt: number; hit?: undefined }
);

interface Graph extends Mixer {
  ctx: AudioContext;
  /** 手で弾いた音だけを通す加工。 */
  bender: Bender;
}

/**
 * 再生1回分。停止のたびに出口ごと捨てるので、
 * 前の回の予約済みの音が、次の再生に混ざらない。
 */
interface Session {
  drums: GainNode;
  chords: GainNode;
  bass: GainNode;
  melody: GainNode;
  recording: GainNode;
  /** 鳴らしている録音。次の周の頭で切る。 */
  voice?: { id: string; player: ReturnType<typeof playRecording> };
  /** 録音中の1周。テンポとパターンを固定し、1周で予約をやめ、前の録音は鳴らさない。 */
  take?: { tempo: number; end: number; pattern: PatternId; silent: boolean };
  sources: Set<AudioScheduledSourceNode>;
  voices: Set<Scheduled>;
  /** 最初の音を鳴らす時刻。 */
  startTime: number;
  /** 鳴らし始めるステップ。 */
  startStep: number;
  /** 途中から鳴らすとき、その前から続いている音をまだ鳴らしていないか。 */
  joining: boolean;
  /** 予約に使っているテンポ。 */
  tempo: number;
  /** 次に予約する位置。pattern は、そこにあるはずのパターン。 */
  cursor: SongPosition & { pattern: PatternId };
  queue: (SongPosition & { pattern: PatternId })[];
  timer: ReturnType<typeof setInterval> | undefined;
}

/** 録音の1周分の時刻（どれも AudioContext の秒）。 */
export interface Take {
  ctx: AudioContext;
  countStart: number;
  songStart: number;
  tempo: number;
  loopSeconds: number;
  /** 録るパターン。 */
  pattern: PatternId;
}

/** 録音に使う分を足した再生機能。 */
export interface TakeEngine extends Engine {
  /** 利用者の操作の中で呼び、音を出せる状態にしておく。 */
  unlock(): AudioContext;
  /** 鍵盤で弾きそうな音とドラムの波形を先に作る。前の分は取りやめる。戻り値でも取りやめる。 */
  warm(part: NotePart, pitches: readonly Pitch[]): () => void;
  /**
   * 1小節のカウントのあと、曲を先頭から1周だけ鳴らす。
   * song が false なら曲の音を出さず位置だけ進め、count が false ならカウントの音を出さない。
   */
  startTake(options?: { song?: boolean; count?: boolean }): Promise<Take>;
}

/**
 * 次の処理の番まで待つ。currentTime は1つの処理の中では進まないので、音を作る重い計算のあとに
 * そのまま予約すると、最初の音の時刻を過ぎてしまうことがある（特にFirefox）。
 */
const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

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
  let preferred: PlayMode = "pattern";
  /** 利用者が置いた、鳴らし始める所。 */
  let placed = 0;
  /** 通し再生を止めた所。次の通し再生は、ここから続ける。棒を動かしたら忘れる。 */
  let paused: { index: number; step: number; pattern: PatternId } | undefined;
  let cancelWarm: (() => void) | undefined;
  /** 再生、試聴、手で叩く音で分け合い、ハイハットを止め合う。 */
  const playDrum = createDrums();

  /** 今の再生が、並びの通しか。録音の1周はいつもパターン1つ。 */
  const throughSong = (current: Session, song: Song) => !current.take && effectiveMode(preferred, song) === "song";
  /** 鳴らし始めるステップ。曲を短くして外に出たら、頭に戻す。 */
  const startStep = () => (placed < songSteps(getSong()) ? placed : 0);
  /** くり返し再生で鳴らすパターン。 */
  const loopPattern = (current: Session, song: Song): Pattern =>
    (current.take && patternOf(song, current.take.pattern)) || selectedPattern(song);

  function getGraph(): Graph {
    if (graph) return graph;
    const ctx = new AudioContext();
    const mixer = createMixer(ctx, getSong());
    const bender = createBender(ctx, {
      melody: { out: mixer.melody, reverb: mixer.reverbFor.melody },
      bass: { out: mixer.bass, reverb: mixer.reverbFor.bass },
    });
    graph = { ctx, bender, ...mixer };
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

  /** 1打か1音を専用の出口につないで鳴らし、全部の音源が終わったら忘れる。 */
  function voice(ctx: AudioContext, target: Session, bus: AudioNode, play: (out: AudioNode) => Voice) {
    const out = ctx.createGain();
    out.connect(bus);
    const sources = play(out);
    track(target, sources);
    return { out, sources };
  }

  function remember(target: Session, scheduled: Scheduled): void {
    target.voices.add(scheduled);
    let left = scheduled.sources.length;
    for (const source of scheduled.sources) {
      source.addEventListener("ended", () => {
        if (--left > 0) return;
        target.voices.delete(scheduled);
        scheduled.out.disconnect();
      });
    }
  }

  function scheduleNote(
    ctx: AudioContext, target: Session, song: Song, part: PitchedPart, note: Note,
    time: number, tempo: number, pattern: PatternId, skipped = 0,
  ): void {
    const seconds = (note.length - skipped) * stepSeconds(tempo);
    const sound = soundOf(song, part);
    const tail = noteTail(sound);
    const played = voice(ctx, target, target[part], (out) => playNote(ctx, out, note.pitch, time, seconds, sound));
    const end = time + seconds;
    remember(target, { ...played, note, part, pattern, time, end, tail, stopAt: end + tail, fadeStart: Infinity });
  }

  /** まだ鳴り始めていない音を、鳴らさないことにする。 */
  function cancel(ctx: AudioContext, target: Session, scheduled: Scheduled): void {
    scheduled.out.gain.setValueAtTime(0, ctx.currentTime);
    for (const source of scheduled.sources) {
      source.stop(ctx.currentTime);
      target.sources.delete(source);
    }
    target.voices.delete(scheduled);
  }

  /** endの時刻（過ぎていれば今すぐ）に向けて、短くフェードして止める。 */
  function fadeOut(ctx: AudioContext, scheduled: Scheduled, end: number): void {
    const now = ctx.currentTime;
    const start = Math.max(now, end - FADE_SEC);
    // 下げ始めたあとや、もっと早く下げる予定があるときは触らない。
    if (scheduled.fadeStart <= now || scheduled.fadeStart <= start) return;
    scheduled.fadeStart = start;
    const { gain } = scheduled.out;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(1, start);
    gain.linearRampToValueAtTime(0, start + FADE_SEC);
    for (const source of scheduled.sources) source.stop(start + FADE_SEC);
  }

  /** 予約した音を、変わった曲に合わせる。 */
  function reconcile(ctx: AudioContext, current: Session, song: Song): void {
    const now = ctx.currentTime;
    const oldTempo = current.tempo;
    // 録音の1周はテンポを固定している。
    const tempo = current.take?.tempo ?? song.tempo;
    current.tempo = tempo;
    // 新しいテンポは、まだ予約していないステップから効く。
    const pivot = current.cursor.time;
    const through = throughSong(current, song);
    const looped = loopPattern(current, song);
    for (const scheduled of [...current.voices]) {
      // くり返し再生は開いたパターンに、通し再生は予約したときのパターンに合わせる
      const content = through ? patternOf(song, scheduled.pattern) : looped;
      if (content) scheduled.pattern = content.id;
      const waiting = scheduled.time > now;
      if (scheduled.hit) {
        const { row, step } = scheduled.hit;
        if (waiting && !content?.drums[row]?.includes(step)) {
          cancel(ctx, current, scheduled);
        }
        continue;
      }
      const old = scheduled.note;
      // 同じ高さ・同じ開始の音が別の列にもあるので、同じ列の中だけで照合する
      const { part } = scheduled;
      const note = content && sounding(content, part).find((n) => n.pitch === old.pitch && n.start === old.start);
      if (!note) {
        if (waiting) cancel(ctx, current, scheduled);
        else fadeOut(ctx, scheduled, now + FADE_SEC);
        continue;
      }
      if (waiting && note.length !== old.length) {
        cancel(ctx, current, scheduled);
        scheduleNote(ctx, current, song, part, note, scheduled.time, tempo, scheduled.pattern);
        continue;
      }
      let { end } = scheduled;
      if (end > pivot) end = pivot + ((end - pivot) * oldTempo) / tempo;
      end += (note.length - old.length) * stepSeconds(tempo);
      scheduled.note = note;
      scheduled.end = end;
      // 早く終わるようになった分だけ止める。延びた音は、予約した長さで終わる。
      if (end + scheduled.tail < scheduled.stopAt - 0.001) {
        scheduled.stopAt = end + scheduled.tail;
        fadeOut(ctx, scheduled, scheduled.stopAt);
      }
    }
  }

  /** 前の録音を time で切り、play なら offset 秒の所から鳴らす。 */
  function scheduleRecording(
    ctx: AudioContext, current: Session, song: Song, time: number, play: boolean, offset: number,
  ): void {
    current.voice?.player.endAt(time);
    current.voice = undefined;
    const audio = play && song.recording && getRecording(song.recording.id);
    if (!audio) return;
    let buffer = buffers.get(audio);
    if (!buffer) buffers.set(audio, (buffer = toAudioBuffer(ctx, audio)));
    const player = playRecording(ctx, current.recording, buffer, time, offset);
    current.voice = { id: song.recording!.id, player };
    track(current, [player.source]);
  }

  function tick(ctx: AudioContext, current: Session): void {
    const song = getSong();
    const { take, cursor } = current;
    const tempo = take?.tempo ?? song.tempo;
    const through = throughSong(current, song);
    const entries = through ? song.arrangement.map((id) => patternOf(song, id)!) : [loopPattern(current, song)];
    let { index } = cursor;
    // パターンの途中で並びが変わったら、鳴らしていたパターンの近い方へ移る
    if (through && cursor.step > 0 && entries[index]?.id !== cursor.pattern) {
      const found = entries
        .map((entry, i) => (entry.id === cursor.pattern ? i : -1))
        .filter((i) => i >= 0)
        .sort((a, b) => Math.abs(a - cursor.index) - Math.abs(b - cursor.index))[0];
      index = found ?? index;
    }
    const lengths = entries.map((entry) => patternSteps(entry));
    const { steps, next } = planSongSteps({ ...cursor, index }, ctx.currentTime, tempo, lengths);
    current.cursor = { ...next, pattern: entries[next.index]!.id };
    // 並びの同じパターンは、1回だけ調べる
    const hits = new Map<PatternId, DrumHit[]>();
    const hitsOf = (pattern: Pattern) => {
      if (!hits.has(pattern.id)) hits.set(pattern.id, drumHits(song, pattern));
      return hits.get(pattern.id)!;
    };
    for (const planned of steps) {
      const { step, time } = planned;
      const pattern = entries[planned.index]!;
      // 浮動小数の誤差で2周目の頭が混ざらないように、半ステップの余裕を取る。
      if (take && time > take.end - stepSeconds(tempo) / 2) break;
      const { joining } = current;
      current.joining = false;
      // 録ったあとで曲の頭が動いていたら、始まる所もずれる
      const sung = step - (song.recording?.start ?? 0);
      if ((step === 0 || sung === 0 || joining) && !take) {
        const own = sung >= 0 && (!through || pattern.id === (song.recording?.pattern ?? "A"));
        scheduleRecording(ctx, current, song, time, own, Math.max(0, sung) * stepSeconds(tempo));
      }
      // 音を出さない1周も、位置は進める
      if (take?.silent) {
        current.queue.push({ ...planned, pattern: pattern.id });
        continue;
      }
      for (const hit of hitsOf(pattern)) {
        if (hit.step !== step) continue;
        const played = voice(ctx, current, current.drums, (out) => playDrum(ctx, out, hit.sound, time, hit.kit));
        remember(current, { ...played, hit, pattern: pattern.id, time, fadeStart: Infinity });
      }
      for (const part of PITCHED_PARTS) {
        for (const note of sounding(pattern, part)) {
          const skipped = step - note.start;
          if (skipped === 0 || (joining && skipped > 0 && skipped < note.length)) {
            scheduleNote(ctx, current, song, part, note, time, tempo, pattern.id, skipped);
          }
        }
      }
      current.queue.push({ ...planned, pattern: pattern.id });
    }
    dropPassed(current.queue, audibleTime(ctx));
  }

  /** 今スピーカーから出ている音の時刻。出力の遅れの分だけ過去。 */
  function audibleTime(ctx: AudioContext): number {
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  function start(
    { ctx, drums, chords, bass: bassOut, melody, recording }: Graph,
    time = ctx.currentTime + START_DELAY_SEC,
    take?: Session["take"],
    entry?: number,
  ): Session {
    const song = getSong();
    const { arrangement, patternId } = song;
    const through = !take && effectiveMode(preferred, song) === "song";
    // 通し再生は、置いた所のパターンから。頭に置いてあるときは、並びの頭から
    let step = take ? 0 : startStep();
    let index = through ? (entry ?? (step > 0 ? arrangement.indexOf(patternId) : 0)) : 0;
    if (index < 0) step = 0;
    if (through && paused && arrangement[paused.index] === paused.pattern) ({ index, step } = paused);
    paused = undefined;
    const bus = (out: AudioNode) => {
      const node = ctx.createGain();
      node.connect(out);
      return node;
    };
    const current: Session = {
      drums: bus(drums),
      chords: bus(chords),
      bass: bus(bassOut),
      melody: bus(melody),
      recording: bus(recording),
      take,
      sources: new Set(),
      voices: new Set(),
      startTime: time,
      startStep: step,
      joining: step > 0,
      tempo: take?.tempo ?? song.tempo,
      cursor: {
        index: Math.max(0, index),
        step,
        time,
        pattern: take?.pattern ?? (through ? arrangement[Math.max(0, index)]! : patternId),
      },
      queue: [],
      timer: undefined,
    };
    session = current;
    tick(ctx, current);
    current.timer = setInterval(() => tick(ctx, current), TICK_MS);
    notify();
    return current;
  }

  async function startTake({ song: audible = true, count = true } = {}): Promise<Take> {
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
    prepareSounds(ctx, song);
    const countStart = ctx.currentTime + 0.1;
    const songStart = countStart + beat * BEATS_PER_BAR;
    const loopSeconds = songSteps(song) * stepSeconds(song.tempo);
    const pattern = song.patternId;
    const end = songStart + loopSeconds;
    const current = start(target, songStart, { tempo: song.tempo, end, pattern, silent: !audible });
    for (let i = 0; count && i < BEATS_PER_BAR; i++) {
      // クリックは全体の音量だけに従う。停止で一緒に消えるように覚えておく。
      track(current, playClick(ctx, master, countStart + i * beat, i === 0));
    }
    return { ctx, countStart, songStart, tempo: song.tempo, loopSeconds, pattern };
  }

  function play(mode?: PlayMode): Promise<void> {
    if (mode && mode !== preferred) {
      const song = getSong();
      const restarts = effectiveMode(mode, song) !== effectiveMode(preferred, song);
      if (restarts && session?.take) return Promise.reject(new CommandError("録音中は再生のしかたを変えられません"));
      preferred = mode;
      // 鳴っていれば、止めて頭から鳴らし直す
      if (restarts && session) stop();
      else notify();
    }
    if (pending) return pending;
    const target = getGraph();
    if (session && target.ctx.state === "running") return Promise.resolve();

    const startedAt = generation;
    // resume()は操作の扱いが切れないうちに呼ぶ必要があるので、ここまでに await を挟まない。
    const attempt = resume(target.ctx)
      .then(async (running) => {
        if (startedAt !== generation) return;
        if (!running) throw new CommandError("画面を一度クリックしてから再生してください");
        if (session) return;
        prepareSounds(target.ctx, getSong());
        await nextTask();
        if (startedAt === generation && !session) start(target);
      })
      .finally(() => {
        if (pending === attempt) pending = undefined;
      });
    pending = attempt;
    return attempt;
  }

  function stop({ stay = false } = {}): void {
    generation++;
    pending = undefined;
    if (stay) placeHere();
    if (silence()) notify();
  }

  /** 今聞こえている所を、次に鳴らし始める所にする。 */
  function placeHere(): void {
    if (!session || !graph || session.take) return;
    const now = audibleTime(graph.ctx);
    dropPassed(session.queue, now);
    const first = session.queue[0];
    if (!first || first.time > now) return;
    if (!elsewhere(session)) placed = first.step;
    if (throughSong(session, getSong())) paused = { index: first.index, step: first.step, pattern: first.pattern };
  }

  /** 録音の1周は、必ず頭から終わりまで鳴らす。 */
  const canSeek = () => !session?.take;

  function seek(step: number): void {
    if (!canSeek()) return;
    paused = undefined;
    const to = Math.min(songSteps(getSong()) - 1, Math.max(0, Math.floor(step)));
    if (!session || !graph) {
      if (to === placed) return;
      placed = to;
      notify();
      return;
    }
    placed = to;
    // 鳴っていれば、そこから鳴らし直す。通し再生では、聞こえている所に一番近い、開いているパターンへ移る
    let entry: number | undefined;
    const song = getSong();
    if (throughSong(session, song)) {
      dropPassed(session.queue, audibleTime(graph.ctx));
      const now = session.queue[0]?.index ?? 0;
      entry = song.arrangement
        .map((id, i) => (id === song.patternId ? i : -1))
        .filter((i) => i >= 0)
        .sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
    }
    silence();
    start(graph, undefined, undefined, entry);
  }

  function shift(steps: number): void {
    if (!canSeek()) return;
    if (session && graph) {
      if (elsewhere(session)) return;
      dropPassed(session.queue, audibleTime(graph.ctx));
      seek((session.queue[0]?.step ?? session.startStep) + steps);
      return;
    }
    paused = undefined;
    // 頭に置いてあれば、頭のまま
    if (placed === 0) return;
    placed = Math.min(songSteps(getSong()) - 1, Math.max(0, placed + steps));
    notify();
  }

  /** 今の再生を消す。鳴っていなければfalse。 */
  function silence(): boolean {
    if (!session || !graph) return false;
    const { drums, chords, bass, melody, recording, sources, timer } = session;
    const buses = [drums, chords, bass, melody, recording];
    session = undefined;
    clearInterval(timer);

    const now = graph.ctx.currentTime;
    for (const bus of buses) {
      bus.gain.setValueAtTime(1, now);
      bus.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    }
    // 開始前の時刻でstopした音源は鳴らないので、予約済みの音もこれで消える。
    for (const source of sources) source.stop(now + FADE_SEC);
    setTimeout(() => {
      for (const bus of buses) bus.disconnect();
    }, 200);
    return true;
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

  /** 通し再生で、選んでいるパターンではない所が聞こえているか。 */
  function elsewhere(current: Session): boolean {
    const song = getSong();
    return throughSong(current, song) && current.queue[0]?.pattern !== song.patternId;
  }

  return {
    play,
    stop,
    seek,
    shift,
    canSeek,
    startStep,
    playMode: () => preferred,
    setPlayMode(mode) {
      if (mode === preferred) return;
      if (session || pending) {
        play(mode).catch(() => {});
        return;
      }
      preferred = mode;
      notify();
    },
    playingEntry() {
      if (!session || !graph || !throughSong(session, getSong())) return null;
      const now = audibleTime(graph.ctx);
      dropPassed(session.queue, now);
      const first = session.queue[0];
      return first && first.time <= now ? first.index : null;
    },
    startTake,
    unlock() {
      const { ctx } = getGraph();
      void resume(ctx);
      return ctx;
    },
    warm(part, pitches) {
      cancelWarm?.();
      const song = getSong();
      return (cancelWarm = warmSounds(getGraph().ctx, soundOf(song, part), pitches, song.kits[firstSlot(song)]));
    },
    isPlaying: () => session !== undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    currentStep() {
      if (!session || !graph) return null;
      const step = audibleStep(session.queue, audibleTime(graph.ctx));
      return elsewhere(session) ? null : step;
    },
    previewDrum(sound, kit = kitForSound(getSong(), sound)) {
      preview(({ ctx, drums }, time) => void playDrum(ctx, drums, sound, time, kit));
    },
    previewNote(pitch, part = "melody") {
      preview((target, time) => void playNote(target.ctx, target[part], pitch, time, 0.3, soundOf(getSong(), part)));
    },
    hitDrum(sound, kit = kitForSound(getSong(), sound)) {
      const { ctx, drums } = getGraph();
      const begin = () => void playDrum(ctx, drums, sound, ctx.currentTime, kit);
      if (ctx.state === "running") begin();
      else void resume(ctx).then((running) => running && begin());
    },
    noteOn(pitch, part = "melody") {
      const target = getGraph();
      const { ctx } = target;
      let release: (() => void) | undefined;
      let released = false;
      const begin = () => {
        if (released) return;
        const sound = soundOf(getSong(), part);
        // ベンダーは、手で弾いた音だけに効く
        release =
          part === "chords"
            ? holdNote(ctx, target.chords, pitch, sound)
            : holdNote(ctx, target.bender.input[part], pitch, sound, target.bender.bend);
      };
      // 鍵盤の遅れを増やさないよう、動いているときは待たずに鳴らす。
      if (ctx.state === "running") begin();
      else void resume(ctx).then((running) => running && begin());
      return () => {
        released = true;
        release?.();
      };
    },
    setBender(state) {
      // まだ何も鳴らしていなければ、戻すものもない
      if (state || graph) getGraph().bender.set(state);
    },
    position() {
      if (!session || !graph) return null;
      const now = audibleTime(graph.ctx);
      const tempo = session.take?.tempo ?? getSong().tempo;
      const position = audiblePosition(session.queue, now, tempo);
      if (position !== null && elsewhere(session)) return null;
      if (position !== null || now >= session.startTime) return position;
      // 鳴り始める前。録音はカウント中なので、あと何ステップかを負の数で返す。
      // 普段の再生は、押してから音が出るまでの短い間なので、鳴らし始める所とみなす。
      return session.take ? (now - session.startTime) / stepSeconds(tempo) : session.startStep;
    },
    songChanged(song) {
      if (!graph) return;
      const { ctx, update } = graph;
      // 外した・取り替えた録音は、周の終わりを待たずに止める。
      if (session?.voice && session.voice.id !== song.recording?.id) {
        session.voice.player.endAt(ctx.currentTime + FADE_SEC);
        session.voice = undefined;
      }
      if (session) reconcile(ctx, session, song);
      update(song, ctx.currentTime);
    },
  };
}
