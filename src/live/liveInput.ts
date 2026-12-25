import { songSteps, type DrumSound, type Pitch, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Player } from "./player";

/** 画面の外（スマホなど）から弾くための口。鍵盤と同じ道を通り、記録も同じように働く。 */
export interface LiveInput {
  press(source: string, pitch: Pitch): void;
  release(source: string): void;
  releasePrefix(prefix: string): void;
  drum(sound: DrumSound): void;
  /** 利用者の操作の中で呼び、音を出せる状態にする。 */
  unlock(): void;
}

export interface LiveInputDeps {
  player: Pick<Player, "press" | "release" | "releasePrefix">;
  engine: Pick<Engine, "hitDrum" | "position" | "isPlaying"> & { unlock?(): unknown };
  getSong(): Song;
  isRecording(): boolean;
  act(name: string, input: unknown): unknown;
}

export function createLiveInput({ player, engine, getSong, isRecording, act }: LiveInputDeps): LiveInput {
  return {
    press: (source, pitch) => player.press(source, pitch),
    release: (source) => player.release(source),
    releasePrefix: (prefix) => player.releasePrefix(prefix),
    drum(sound) {
      engine.hitDrum(sound);
      if (!isRecording() || !engine.isPlaying()) return;
      const song = getSong();
      const position = engine.position();
      // 鍵盤と同じく、聞こえていないパターンと録音のカウント中は記録しない
      if (position === null || position < -0.5) return;
      // 一番近いマスに付ける。曲の終わりに丸まったら、先頭のマス
      const step = Math.round(Math.max(0, position)) % songSteps(song);
      if (!song.drums.some((hit) => hit.sound === sound && hit.step === step)) {
        void act("set_drum", { sound, step, on: true });
      }
    },
    unlock: () => void engine.unlock?.(),
  };
}

let current: LiveInput | null = null;

/** 鍵盤の部品が、自分の口をここに置く。 */
export function setLiveInput(input: LiveInput | null): void {
  current = input;
}

export function getLiveInput(): LiveInput | null {
  return current;
}
