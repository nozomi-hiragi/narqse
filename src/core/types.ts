import type { DrumKit, DrumSound, NotePart, Pitch, PitchedPart, Song } from "./song";

/** WebMCPのツールと同じ形。画面も、外からつなぐ部分も、この形だけを知っていればよい。 */
export interface Command {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  execute(input: unknown): unknown | Promise<unknown>;
}

/** 利用者やAIにそのまま見せてよい、日本語のエラー。 */
export class CommandError extends Error {
  override name = "CommandError";
  /** 外から呼んだ側が、直し方を判断するための種類。 */
  readonly code: CommandErrorCode;

  constructor(message: string, code: CommandErrorCode = "failed") {
    super(message);
    this.code = code;
  }
}

export type CommandErrorCode = "unknown_tool" | "invalid_input" | "failed";

/** pattern は選んでいるパターンのくり返し、song は並びの通し再生。 */
export type PlayMode = "pattern" | "song";

/** 命令から見た再生機能。 */
export interface Transport {
  /** mode を省くと、今の再生のしかたのまま。 */
  play(mode?: PlayMode): Promise<void>;
  /** stay なら、次の再生を今聞こえている所から始める。省くと、鳴らし始めた所に戻る。 */
  stop(options?: { stay?: boolean }): void;
  /** 開いているパターンの頭に steps だけ足した（負なら消した）ときに、棒を同じ中身の所に残す。 */
  shift?(steps: number): void;
}

/** ベンダーでずらせる高さの上限（半音）。 */
export const MAX_BEND = 48;

/** ベンダーが、弾いた音に付ける変化。 */
export interface BenderState {
  /** 高さのずれ（半音、小数も可）。±MAX_BEND まで。 */
  pitch: number;
  /** -1で一番こもり、0で元の音、1で一番明るい。 */
  wah: number;
  /** ビブラートの深さ（半音）。 */
  vibrato: number;
  /** 音量の倍率。 */
  volume: number;
  /** 響きへ送る量（0〜1）。 */
  reverb: number;
}

/** 元の音のまま。 */
export const NEUTRAL_BENDER: BenderState = { pitch: 0, wah: 0, vibrato: 0, volume: 1, reverb: 0 };

/** 画面から見た再生機能。src/audio/engine.ts の createEngine(getSong) が返す。 */
export interface Engine extends Transport {
  isPlaying(): boolean;
  /** 再生と停止が切り替わったときに呼ぶ。戻り値で購読をやめる。 */
  subscribe(listener: () => void): () => void;
  /** 画面で選んでいる再生のしかた。パターンも並びも1つだけなら、songでもくり返しと同じ。 */
  playMode(): PlayMode;
  /** 再生中に変えると、鳴らし直す。 */
  setPlayMode(mode: PlayMode): void;
  /** 鳴らし始める所を、開いているパターンのステップで決める。再生中は、すぐそこから鳴らし直す。録音中は何もしない。 */
  seek(step: number): void;
  /** seek で動かせるか。録音中（カウント中も）はfalse。 */
  canSeek(): boolean;
  /** seek で決めた、鳴らし始める所。変わったら subscribe に知らせる。 */
  startStep(): number;
  /** 通し再生で今聞こえている、並びの中の位置（0始まり）。それ以外はnull。 */
  playingEntry(): number | null;
  /**
   * 今聞こえているステップ。停止中はnull。画面がrequestAnimationFrameで読む。
   * 通し再生で、選んでいるパターン以外が鳴っている間もnull。
   */
  currentStep(): number | null;
  /** 停止中だけ試聴音を鳴らす。再生中は何もしない。kit を省くと、その音の一番上の行のキット。 */
  previewDrum(sound: DrumSound, kit?: DrumKit): void;
  /** part を省くとメロディの音色。 */
  previewNote(pitch: Pitch, part?: NotePart): void;
  /** 外から叩いたドラム用。再生中も鳴る。 */
  hitDrum(sound: DrumSound, kit?: DrumKit): void;
  /** 鍵盤用と、コード進行の試聴用。離すまで鳴らし続ける。戻り値を呼ぶと音を止める。再生中も鳴る。 */
  noteOn(pitch: Pitch, part?: PitchedPart): () => void;
  /** noteOn で鳴らした音を変える。鳴っている音にも、これから鳴らす音にも効く。nullは使っていない状態で、元の音に戻る。 */
  setBender(state: BenderState | null): void;
  /**
   * 今聞こえている位置を小数のステップで返す（3.5なら4つ目のマスの真ん中）。停止中はnull。
   * 録音のカウント中は、曲の先頭までの残りを負の数で返す。
   * 普段の再生で、音が出るまでの短い間は、鳴らし始める所。
   */
  position(): number | null;
  /** 音量の変化を、鳴っている音にすぐ反映する。 */
  songChanged(song: Song): void;
}

/** src/core/history.ts の createHistory(initial, now?) が返す。 */
export interface History {
  getSong(): Song;
  /** mergeKeyが同じ変更が1秒以内に続いたら、履歴の1回分にまとめる。 */
  update(change: (song: Song) => Song, mergeKey?: string): void;
  /** 元に戻す対象にせずに変える（どのパターンを開くかなど）。 */
  amend(change: (song: Song) => Song): void;
  /** 戻せたらtrue。view で、戻したあとに開く所を選べる。 */
  undo(view?: (restored: Song, current: Song) => Song): boolean;
  redo(view?: (restored: Song, current: Song) => Song): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(listener: () => void): () => void;
  /** 別の曲に差し替える。元に戻す履歴も空にする。 */
  reset(song: Song): void;
}

export type SaveStatus = "saved" | "saving" | "failed";

/** src/storage/autosave.ts の createAutosave(history, storage?) が返す。 */
export interface Autosave {
  getStatus(): SaveStatus;
  subscribe(listener: () => void): () => void;
  flush(): void;
}

export type RecorderPhase = "idle" | "preparing" | "countin" | "recording" | "saving";

export interface RecorderState {
  readonly phase: RecorderPhase;
  /** カウント中の拍（1〜4）。それ以外は0。 */
  readonly beat: number;
  /** 利用者に伝える、日本語の失敗や注意。 */
  readonly message: string | null;
  /** 今の曲の録音の音が見つからない。 */
  readonly missing: boolean;
}

/** src/recording/recorder.ts の createRecorder が返す。マイクを使うので命令にはしない。 */
export interface Recorder {
  getState(): RecorderState;
  subscribe(listener: () => void): () => void;
  start(): Promise<void>;
  cancel(): void;
}

/** 画面の <App> が受け取るもの。 */
export interface AppProps {
  history: History;
  engine: Engine;
  autosave: Autosave;
  recorder: Recorder;
  /** 命令を呼ぶ。失敗したらCommandErrorでrejectする。 */
  run(name: string, input?: unknown): Promise<unknown>;
}
