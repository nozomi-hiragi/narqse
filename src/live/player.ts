import { stepSeconds } from "../audio/timing";
import { songSteps, type Note, type NotePart, type Pitch, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { backdate, quantizeNote } from "./quantize";

/** 弾き方。silent は鳴らさない（スマホで鳴らしている）。ago は弾いてから今までのミリ秒。 */
export interface How {
  silent?: boolean;
  ago?: number;
}

interface Held {
  pitch: Pitch;
  /** 押し始めたときの列。途中で切り替わっても、記録はこの列に入れる。 */
  part: NotePart;
  /** この音を押している指やキー。全部離れたら止める。 */
  sources: Set<string>;
  /** sourcesのうち、ここでは鳴らさないもの。 */
  quiet: Set<string>;
  /** 鳴らしていれば、止める関数。 */
  off: (() => void) | null;
  /** 記録する場合の、押したときの情報。 */
  take: { position: number; time: number; tempo: number } | null;
}

/** 鳴り始めより早く弾いた音を、先頭として記録する幅（ステップ数）。 */
const EARLY_STEPS = 0.5;

export interface PlayerDeps {
  engine: Pick<Engine, "noteOn" | "position" | "isPlaying">;
  getSong(): Song;
  isRecording(): boolean;
  /** 今弾いている列。省くとメロディ。 */
  getPart?(): NotePart;
  place(note: Note, part: NotePart): void;
  onChange(held: ReadonlySet<Pitch>): void;
  /** ミリ秒の時計。 */
  now?(): number;
}

/**
 * 画面の鍵盤、パソコンのキー、MIDIをまとめて受ける。
 * 同じ列の同じ高さは1つの音にする（記録した音符どうしが消し合わないように）。
 */
export function createPlayer({
  engine, getSong, isRecording, getPart = () => "melody", place, onChange, now = () => performance.now(),
}: PlayerDeps) {
  const held = new Map<`${NotePart}:${Pitch}`, Held>();
  const changed = () => onChange(new Set([...held.values()].map((note) => note.pitch)));

  function end(note: Held, record: boolean): void {
    held.delete(`${note.part}:${note.pitch}`);
    note.off?.();
    const { pitch, part, take } = note;
    if (!record || !take) return;
    // 押している間に曲が短くなることがあるので、離した時点の長さに収める
    const totalSteps = songSteps(getSong());
    if (take.position >= totalSteps) return;
    const length = (now() - take.time) / 1000 / stepSeconds(take.tempo);
    place({ pitch, ...quantizeNote(take.position, length, totalSteps) }, part);
  }

  function releaseWhere(match: (source: string) => boolean, record = true): void {
    let ended = false;
    for (const note of held.values()) {
      for (const source of note.sources) {
        if (!match(source)) continue;
        note.sources.delete(source);
        note.quiet.delete(source);
      }
      if (note.sources.size > 0) {
        if (note.quiet.size === note.sources.size) {
          note.off?.();
          note.off = null;
        }
        continue;
      }
      end(note, record);
      ended = true;
    }
    if (ended) changed();
  }

  return {
    press(source: string, pitch: Pitch, { silent = false, ago = 0 }: How = {}): void {
      const part = getPart();
      if (held.get(`${part}:${pitch}`)?.sources.has(source)) return;
      // 1つの指やキーが鳴らす音は1つ。
      releaseWhere((other) => other === source);
      const current = held.get(`${part}:${pitch}`);
      if (current) {
        current.sources.add(source);
        if (silent) current.quiet.add(source);
        else current.off ??= engine.noteOn(pitch, part);
        return;
      }
      let take: Held["take"] = null;
      if (isRecording() && engine.isPlaying()) {
        const song = getSong();
        const heard = engine.position();
        const position = heard === null ? null : backdate(heard, ago, song.tempo, songSteps(song));
        // 録音のカウント中（負の数）は記録しない。鳴り始めの直前だけは先頭とみなす。
        if (position !== null && position >= -EARLY_STEPS) {
          take = { position: Math.max(0, position), time: now(), tempo: song.tempo };
        }
      }
      const off = silent ? null : engine.noteOn(pitch, part);
      held.set(`${part}:${pitch}`, { pitch, part, sources: new Set([source]), quiet: new Set(silent ? [source] : []), off, take });
      changed();
    },
    release(source: string): void {
      releaseWhere((other) => other === source);
    },
    /** 名前が prefix で始まるものをまとめて離す。 */
    releasePrefix(prefix: string): void {
      releaseWhere((source) => source.startsWith(prefix));
    },
    releaseAll(): void {
      releaseWhere(() => true);
    },
    /** 部品が消えるとき用。音を止めるだけで、記録はしない。 */
    silence(): void {
      releaseWhere(() => true, false);
    },
  };
}

export type Player = ReturnType<typeof createPlayer>;
