import type { DrumSound, Pitch, Song } from "./song";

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

/** 命令から見た再生機能。 */
export interface Transport {
  play(): Promise<void>;
  stop(): void;
}

/** 画面から見た再生機能。src/audio/engine.ts の createEngine(getSong) が返す。 */
export interface Engine extends Transport {
  isPlaying(): boolean;
  /** 再生と停止が切り替わったときに呼ぶ。戻り値で購読をやめる。 */
  subscribe(listener: () => void): () => void;
  /** 今聞こえているステップ。停止中はnull。画面がrequestAnimationFrameで読む。 */
  currentStep(): number | null;
  /** 停止中だけ試聴音を鳴らす。再生中は何もしない。 */
  previewDrum(sound: DrumSound): void;
  previewNote(pitch: Pitch): void;
  /** 鍵盤用。離すまで鳴らし続ける。戻り値を呼ぶと音を止める。再生中も鳴る。 */
  noteOn(pitch: Pitch): () => void;
  /**
   * 今聞こえている位置を小数のステップで返す（3.5なら4つ目のマスの真ん中）。停止中はnull。
   * 録音のカウント中は、曲の先頭までの残りを負の数で返す。
   * 普段の再生で、音が出るまでの短い間は0。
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
  /** 戻せたらtrue。 */
  undo(): boolean;
  redo(): boolean;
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
