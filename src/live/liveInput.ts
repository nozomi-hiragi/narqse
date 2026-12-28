import { songSteps, type DrumKit, type DrumSound, type MelodySound, type NotePart, type Pitch, type Song } from "../core/song";
import { firstSlot, rowSounds } from "../core/drumRows";
import type { Engine } from "../core/types";
import type { How, Player } from "./player";
import { backdate } from "./quantize";

/** 画面の外（スマホなど）から弾くための口。鍵盤と同じ道を通り、記録も同じように働く。 */
export interface LiveInput {
  press(source: string, pitch: Pitch, how?: How): void;
  release(source: string): void;
  releasePrefix(prefix: string): void;
  drum(sound: DrumSound, how?: How): void;
  /** 今弾くと鳴る音色。ベースの列を開いていれば、ベースの音色。 */
  sounds(): { sound: MelodySound; kit: DrumKit };
  /** 曲のドラムの行にある音。同じ音は1つにまとめる。 */
  rows(): readonly DrumSound[];
  /** 利用者の操作の中で呼び、音を出せる状態にする。 */
  unlock(): void;
  /** 弾きそうな音を、先に作っておく。 */
  warm(pitches: readonly Pitch[]): void;
}

export interface LiveInputDeps {
  player: Pick<Player, "press" | "release" | "releasePrefix">;
  engine: Pick<Engine, "hitDrum" | "position" | "isPlaying"> & {
    unlock?(): unknown;
    warm?(part: NotePart, pitches: readonly Pitch[]): unknown;
  };
  getSong(): Song;
  getPart?(): NotePart;
  isRecording(): boolean;
  act(name: string, input: unknown): unknown;
}

export function createLiveInput({ player, engine, getSong, getPart = () => "melody", isRecording, act }: LiveInputDeps): LiveInput {
  return {
    press: (source, pitch, how) => player.press(source, pitch, how),
    release: (source) => player.release(source),
    releasePrefix: (prefix) => player.releasePrefix(prefix),
    sounds() {
      const song = getSong();
      return { sound: getPart() === "bass" ? song.bassSound : song.melodySound, kit: song.kits[firstSlot(song)]! };
    },
    rows: () => rowSounds(getSong()),
    drum(sound, { silent = false, ago = 0 } = {}) {
      if (!silent) engine.hitDrum(sound);
      if (!isRecording() || !engine.isPlaying()) return;
      const song = getSong();
      const heard = engine.position();
      // 鍵盤と同じく、聞こえていないパターンと録音のカウント中は記録しない
      if (heard === null) return;
      const position = backdate(heard, ago, song.tempo, songSteps(song));
      if (position < -0.5) return;
      // 一番近いマスに付ける。曲の終わりに丸まったら、先頭のマス
      const step = Math.round(Math.max(0, position)) % songSteps(song);
      const row = song.drumRows.find((each) => each.sound === sound);
      if (!row || !song.drums[row.id]?.includes(step)) {
        void act("set_drum", { sound, step, on: true });
      }
    },
    unlock: () => void engine.unlock?.(),
    warm: (pitches) => void engine.warm?.(getPart(), pitches),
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
