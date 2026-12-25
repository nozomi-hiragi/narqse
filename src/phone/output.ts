/** 音を出す場所の切り替え。音の部品は、スマホで鳴らすときにだけ読み込む。 */

export type Output = "pc" | "phone" | "both";
export const parseOutput = (text: string | null): Output | null =>
  text === "pc" || text === "phone" || text === "both" ? text : null;

export interface Speaker {
  press(finger: string, note: number): void;
  release(finger: string): void;
  releaseAll(): void;
  drum(drum: number): void;
  setTimbre(sound: string, kit: string): void;
}

export interface OutputDeps {
  createContext(): AudioContext;
  load(context: AudioContext): Promise<Speaker>;
  /** 読み込みが終わったか、失敗した。 */
  onChange(): void;
}

/** iPhoneの消音スイッチがオンでも鳴らすための口。ないブラウザもある。 */
function setAudioSession(type: "playback" | "auto"): void {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
}

export function createOutput({ createContext, load, onChange }: OutputDeps) {
  let output: Output = "pc";
  let context: AudioContext | undefined;
  let speaker: Speaker | undefined;
  let loading = false;
  let failed = false;
  let timbre: [string, string] | undefined;
  const active = () => (output === "pc" ? undefined : speaker);

  function wake(): void {
    // iPhoneは "interrupted" にもなる
    if (output !== "pc" && context && context.state !== "running") void context.resume().catch(() => {});
  }

  function fail(): void {
    loading = false;
    failed = true;
    onChange();
  }

  return {
    /** 利用者の操作の中で呼ぶと、その場で音を出せる状態になる。 */
    set(next: Output): void {
      speaker?.releaseAll();
      output = next;
      if (next === "pc") {
        setAudioSession("auto");
        void context?.suspend().catch(() => {});
        return;
      }
      setAudioSession("playback");
      try {
        context ??= createContext();
      } catch {
        fail();
        return;
      }
      wake();
      if (speaker || loading) return;
      loading = true;
      failed = false;
      load(context).then((loaded) => {
        loading = false;
        speaker = loaded;
        if (timbre) loaded.setTimbre(...timbre);
        onChange();
      }, fail);
    },
    wake,
    /** PCで鳴らさないのは、スマホで鳴らせるときだけ。 */
    mutesPc: () => output === "phone" && speaker !== undefined,
    failed: () => output !== "pc" && failed,
    press: (finger: string, note: number) => active()?.press(finger, note),
    release: (finger: string) => speaker?.release(finger),
    releaseAll: () => speaker?.releaseAll(),
    drum: (drum: number) => active()?.drum(drum),
    setTimbre(sound: string, kit: string): void {
      timbre = [sound, kit];
      speaker?.setTimbre(sound, kit);
    },
  };
}
