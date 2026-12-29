import {
  chordNameByDegree, chordOfDegree, type DegreeChord, type TypedChord,
} from "../../live/chords";
import { BARS_OPTIONS, sortNotes, STEPS_PER_BAR, type Bars, type ChordBlock, type Note, type SongKey } from "../../core/song";
import { chordLaneNotes } from "../../core/chordLane";
import p4536 from "./p4536.json";
import p6451 from "./p6451.json";
import p15634145 from "./p15634145.json";
import p1564 from "./p1564.json";
import p6415 from "./p6415.json";
import p4156 from "./p4156.json";
import p456 from "./p456.json";
import p4561 from "./p4561.json";
import p1645 from "./p1645.json";
import p1625 from "./p1625.json";
import p6251 from "./p6251.json";
import p1451 from "./p1451.json";
import p14536 from "./p14536.json";
import p14253645 from "./p14253645.json";
import p4361 from "./p4361.json";
import p43651 from "./p43651.json";
import p251 from "./p251.json";
import p2516 from "./p2516.json";
import p3625 from "./p3625.json";
import p2514736 from "./p2514736.json";
import p1736514 from "./p1736514.json";
import p2b21 from "./p2b21.json";
import p4b71 from "./p4b71.json";
import p1s125 from "./p1s125.json";
import p36251 from "./p36251.json";
import pb6b71 from "./pb6b71.json";
import p441 from "./p441.json";
import p1114 from "./p1114.json";
import p15614125 from "./p15614125.json";
import p13362s145 from "./p13362s145.json";
import p114 from "./p114.json";
import p114b6 from "./p114b6.json";
import p356 from "./p356.json";
import p1241 from "./p1241.json";
import p111144115415 from "./p111144115415.json";
import pb741 from "./pb741.json";
import pb6b3b741 from "./pb6b3b741.json";
import p41 from "./p41.json";
import p6543 from "./p6543.json";
import p6666 from "./p6666.json";
import p6312 from "./p6312.json";
import p6545 from "./p6545.json";
import p736 from "./p736.json";
import p1144 from "./p1144.json";
import p13614 from "./p13614.json";
import p1344 from "./p1344.json";
import p134 from "./p134.json";
import p4563 from "./p4563.json";
import p4321 from "./p4321.json";
import p4566 from "./p4566.json";
import p1b645 from "./p1b645.json";
import p1b7b65 from "./p1b7b65.json";
import p1415 from "./p1415.json";
import p1111 from "./p1111.json";
import p12 from "./p12.json";
import p1b7 from "./p1b7.json";
import p62 from "./p62.json";
import p6124 from "./p6124.json";
import p15441515 from "./p15441515.json";
import p1b3b67351 from "./p1b3b67351.json";
import p173625144b736b3b6251625 from "./p173625144b736b3b6251625.json";
import p63651563636515636 from "./p63651563636515636.json";
import p656315636 from "./p656315636.json";
import p156315636 from "./p156315636.json";

/*
 * コード進行「Shinko」。1つ1ファイルで、形は shinko.schema.json のとおり。
 * 足すときは、ファイルを置いて、下の一覧に出したい順で加える。
 */

export interface ShinkoChord extends DegreeChord {
  /** 長さ（小節）。省略すると1。 */
  bars?: number;
}
export interface Shinko {
  shinko: 1;
  id: string;
  name: string;
  aliases: readonly string[];
  mood: string;
  chords: readonly ShinkoChord[];
}

/** 画面に出す順。 */
export const SHINKO = [
  p4536, p6451, p15634145, p1564, p6415, p4156, p456, p4561, p1645, p1625, p6251, p1451, p14536, p14253645,
  p4361, p43651, p251, p2516, p3625, p2514736, p1736514, p2b21, p4b71, p1s125, p36251, pb6b71, p441, p1114,
  p15614125, p13362s145, p114, p114b6, p356, p1241, p111144115415, pb741, pb6b3b741, p41, p6543, p6666, p6312,
  p6545, p736, p1144, p13614, p1344, p134, p4563, p4321, p4566, p1b645, p1b7b65, p1415, p1111, p12, p1b7, p62,
  p6124, p15441515, p1b3b67351, p173625144b736b3b6251625, p63651563636515636, p656315636, p156315636,
] as readonly Shinko[];

export const SHINKO_IDS = SHINKO.map(({ id }) => id) as [string, ...string[]];
export const findShinko = (id: string): Shinko | undefined => SHINKO.find((each) => each.id === id);

const chordSteps = ({ bars = 1 }: ShinkoChord) => Math.round(bars * STEPS_PER_BAR);

/** 進行を頭から1回鳴らす長さ（ステップ数）。 */
export const shinkoSteps = ({ chords }: Shinko): number => chords.reduce((sum, chord) => sum + chordSteps(chord), 0);

export interface ShinkoSlot {
  chord: TypedChord;
  name: string;
  start: number;
  length: number;
}

/** 進行を頭から1回ぶん、鳴らす順に並べる。keyRoot はキーの主音（C=0〜B=11、長調）。 */
export function shinkoSlots({ chords }: Shinko, keyRoot: number): ShinkoSlot[] {
  let start = 0;
  return chords.map((each) => {
    const length = chordSteps(each);
    const slot = { chord: chordOfDegree(each, keyRoot), name: chordNameByDegree(each, keyRoot), start, length };
    start += length;
    return slot;
  });
}

/** 進行を入れたあとのパターンの長さ。1回ぶんが入らなければ、入る長さ（最大8小節）まで伸ばす。 */
export function barsForShinko(progression: Shinko, bars: Bars): Bars {
  const steps = shinkoSteps(progression);
  if (bars * STEPS_PER_BAR >= steps) return bars;
  return BARS_OPTIONS.find((each) => each >= bars && each * STEPS_PER_BAR >= steps) ?? Math.max(bars, BARS_OPTIONS.at(-1)!);
}

/** パターンの長さぶんの、コードの段の中身。余る分は頭からくり返し、はみ出す分は切る。 */
export function shinkoBlocks(progression: Shinko, bars: number): ChordBlock[] {
  const total = bars * STEPS_PER_BAR;
  const once = shinkoSteps(progression);
  const blocks: ChordBlock[] = [];
  for (let offset = 0; offset < total; offset += once) {
    let at = offset;
    for (const each of progression.chords) {
      if (at >= total) break;
      const { bars: _, ...chord } = each;
      const length = chordSteps(each);
      blocks.push({ ...chord, start: at, length: Math.min(length, total - at) });
      at += length;
    }
  }
  return blocks;
}

/** 進行の1回分の、ノートの置き方。 */
export function shinkoPass(progression: Shinko): { steps: number; notes: { start: number; length: number }[] } {
  let at = 0;
  const notes = progression.chords.map((each) => {
    const length = chordSteps(each);
    at += length;
    return { start: at - length, length };
  });
  return { steps: at, notes };
}

/** パターンの長さぶんの和音を、その場所のキーで音符にする。 */
export function shinkoNotes(progression: Shinko, keys: readonly SongKey[], bars: number): Note[] {
  return sortNotes(chordLaneNotes({ keys, chords: shinkoBlocks(progression, bars), bars }));
}
