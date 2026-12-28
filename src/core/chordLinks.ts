// コードの境目のつなぎ。前のコードの終わりに、次のコードへ向かう動きを入れる。
import { MAJOR_SCALE } from "../live/chords";
import { PITCHES, pitchMidi, type ChordBlock, type ChordLink, type Note, type Pitch } from "./song";

interface Played {
  chord: ChordBlock;
  /** 次のコードの主音（C=0）。 */
  root: number;
  /** その場所のキーの、長調の主音（C=0）。 */
  key: number;
  notes: readonly Note[];
}

const mod12 = (value: number) => ((value % 12) + 12) % 12;
const at = (midi: number): Pitch | undefined => PITCHES[midi - pitchMidi(PITCHES[0]!)];
const lowest = (notes: readonly Note[]) => Math.min(...notes.map(({ pitch }) => pitchMidi(pitch)));
const MINOR = new Set(["minor", "m7", "m7b5", "dim", "dim7", "m6", "mMaj7", "m9", "madd9", "m69", "mMaj9", "m11", "m13"]);

/** target の手前の、音階の音を count 個。前から順。side が -1 なら下から、1なら上から近づく。 */
function steps(target: number, key: number, side: number, count: number): number[] {
  const scale: readonly number[] = MAJOR_SCALE;
  const found: number[] = [];
  for (let midi = target + side; found.length < count; midi += side) {
    if (scale.includes(mod12(midi - key))) found.unshift(midi);
  }
  return found;
}

interface Linked {
  /** 前のコードの、残る音。 */
  kept: readonly Note[];
  /** つなぎの種類が足した音。 */
  moving: Note[];
  /** つなぎの範囲で聞こえる音の全部。前のコードの残る音も、範囲の中だけを入れる。 */
  heard: Note[];
  /** つなぎの範囲。 */
  start: number;
  length: number;
  /** 直した音の高さの基準。次のコードのルート。 */
  base: number;
}

/** つなぎの範囲で鳴る音と、前のコードの残る音。 */
export function linkNotes(now: Played, next: Played, link: ChordLink): Linked {
  const end = now.chord.start + now.chord.length;
  const length = Math.min(link.length, now.chord.length);
  const from = end - length;
  const cut = (note: Note): Note[] => (note.start >= from ? [] : [{ ...note, length: Math.min(note.length, from - note.start) }]);
  const add = (midis: readonly number[], start: number, long: number): Note[] =>
    midis.flatMap((midi) => {
      const pitch = at(midi);
      return pitch ? [{ pitch, start, length: long }] : [];
    });

  const base = 48 + mod12(next.root);
  const own = link.notes
    // 境目より前から始まる音は、境目から鳴らす
    ?.filter((note) => note.before - note.length < length)
    .flatMap((note) => {
      const before = Math.min(note.before, length);
      return add([base + note.offset], end - before, Math.min(note.length - (note.before - before), before));
    });
  // 直したあとで長くした所には、直した音がないので、コードの音を残す
  const bare = end - Math.min(length, link.made ?? length);
  own?.push(
    ...now.notes.flatMap((note) => {
      const start = Math.max(note.start, from);
      const stop = Math.min(note.start + note.length, bare);
      return stop > start ? [{ ...note, start, length: stop - start }] : [];
    }),
  );
  const done = (kept: readonly Note[], moving: Note[]): Linked => {
    if (own) {
      // 直した音は、範囲の中をまるごと上書きする。前から続いていた音は、鳴らし直さずにのばす
      const long = now.notes.filter((note) => note.start < from && note.start + note.length > from);
      const before = (note: Note) => (note.start === from ? long.find(({ pitch }) => pitch === note.pitch) : undefined);
      const joined = new Set(own.map(before));
      return {
        kept: now.notes.filter((note) => !joined.has(note)).flatMap(cut),
        moving: own.map((note) => {
          const head = before(note);
          return head ? { ...note, start: head.start, length: note.length + from - head.start } : note;
        }),
        heard: own, start: from, length, base,
      };
    }
    const rest = kept.flatMap((note) => {
      const start = Math.max(note.start, from);
      const stop = Math.min(note.start + note.length, end);
      return stop > start ? [{ ...note, start, length: stop - start }] : [];
    });
    return { kept, moving, heard: [...rest, ...moving], start: from, length, base };
  };

  if (link.kind === "walk") {
    if (now.notes.length === 0 || next.notes.length === 0) return done(now.notes, []);
    const target = lowest(next.notes);
    const bass = lowest(now.notes);
    // 今の低い音から近い側を歩く。今の音を通るなら、反対側から近づく
    const count = Math.ceil(length / 2);
    const side = bass > target ? 1 : -1;
    let path: number[];
    if (count > 3) {
      // 長く歩くときは、今の低い音から始める。間が1つ足りなければ、着く直前の半音を足す
      const rest = steps(target, now.key, side, count - 1);
      if (rest[0] === bass) {
        rest.shift();
        rest.splice(-1, 0, rest.at(-1)! + side);
      }
      path = [bass, ...rest];
    } else {
      path = steps(target, now.key, side, count);
      if (path.some((midi) => mod12(midi) === mod12(bass))) path = steps(target, now.key, -side, count);
    }
    // 低い音だけを歩かせて、上の音はそのまま残す
    return done(
      now.notes.flatMap((note) => (pitchMidi(note.pitch) === bass ? cut(note) : [note])),
      path.flatMap((midi, i) => add([midi], from + i * 2, Math.min(2, length - i * 2))),
    );
  }
  const kept = now.notes.flatMap(cut);
  if (link.kind === "early") {
    const first = next.notes.filter(({ start }) => start === next.chord.start);
    return done(kept, first.map(({ pitch }) => ({ pitch, start: from, length })));
  }
  // ツーファイブ。次のコードを主音と見た、2番目と5番目のコードを半分ずつ
  const two = 48 + mod12(next.root + 2);
  const five = 48 + mod12(next.root + 7);
  const half = Math.floor(length / 2);
  return done(kept, [
    ...(half > 0 ? add([0, 3, MINOR.has(next.chord.type) ? 6 : 7, 10].map((step) => two + step), from, half) : []),
    ...add([0, 4, 7, 10].map((step) => five + step), from + half, length - half),
  ]);
}

/** 先取りは、次のコードの頭にも同じ音があれば、鳴らし直さずにのばす。 */
export function tieEarly(moving: readonly Note[], next: readonly Note[], at: number): { moving: Note[]; next: Note[] } {
  const reaches = (note: Note, head: Note) => note.pitch === head.pitch && note.start + note.length === at && head.start === at;
  return {
    moving: moving.map((note) => {
      const head = next.find((each) => reaches(note, each));
      return head ? { ...note, length: note.length + head.length } : note;
    }),
    next: next.filter((head) => !moving.some((note) => reaches(note, head))),
  };
}
