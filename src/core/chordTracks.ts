// コードの段のトラック。トラックごとに進行を1つ持ち、置いたノートへ前から順に、くり返しながらコードを付ける。
import { STEPS_PER_BAR, type ChordBlock, type ChordHit, type ChordLink, type ChordTrack, type Pattern, type TrackChord } from "./song";

type Lane = Pick<Pattern, "chords" | "chordTracks">;
export interface ChordNote {
  start: number;
  length: number;
  style?: ChordBlock["style"];
  beat?: ChordBlock["beat"];
  hits?: readonly ChordHit[];
  link?: ChordLink;
}

export const CHORD_TRACKS_MAX = 6;
/** ノートを押しただけで置くときの長さ（1拍）。 */
export const CHORD_NOTE_LENGTH = 4;

export const trackIdOf = (chord: ChordBlock): number => chord.track ?? 0;
export const chordOnly = ({ degree, shift, type, bass }: TrackChord): TrackChord => ({
  degree, ...(shift && { shift }), type, ...(bass && { bass }),
});
const text = (chord: TrackChord) => JSON.stringify(chordOnly(chord));

/** くり返しになっているコードの並びを、1回分にする。 */
export function onePass(chords: readonly TrackChord[]): TrackChord[] {
  const texts = chords.map(text);
  let length = 1;
  while (length < texts.length && !texts.every((each, i) => each === texts[i % length])) length++;
  return chords.slice(0, length).map(chordOnly);
}

/** 今のトラック。トラックがなかった版の曲は、入っているコードの並びを1本目の進行とみなす。 */
export function tracksOf({ chords, chordTracks }: Lane): readonly ChordTrack[] {
  if (chordTracks && chordTracks.length > 0) return chordTracks;
  return [{ id: 0, name: "", progression: onePass(chords) }];
}

/** ノートに、前から順にコードを付ける。 */
export function sequence<N extends ChordNote>(track: ChordTrack, notes: readonly N[]): (N & ChordBlock)[] {
  if (track.progression.length === 0) return [];
  return [...notes]
    .sort((a, b) => a.start - b.start)
    .map((note, i) => ({ ...note, ...track.progression[i % track.progression.length]!, ...(track.id > 0 && { track: track.id }) }));
}

export const notesOf = ({ chords }: Lane, id: number): ChordNote[] =>
  chords.filter((chord) => trackIdOf(chord) === id).map(({ start, length, style, beat, hits, link }) => ({ start, length, ...(style && { style }), ...(beat && { beat }), ...(hits && { hits }), ...(link && { link }) }));

/** トラックの中身を替える。id のトラックがなければ、下に足す。 */
export function putTrack<L extends Lane>(lane: L, track: ChordTrack, notes: readonly ChordNote[]): L {
  const tracks = tracksOf(lane);
  const chordTracks = tracks.some(({ id }) => id === track.id) ? tracks.map((each) => (each.id === track.id ? track : each)) : [...tracks, track];
  const chords = [...lane.chords.filter((chord) => trackIdOf(chord) !== track.id), ...sequence(track, notes)];
  return { ...lane, chordTracks, chords: chords.sort((a, b) => trackIdOf(a) - trackIdOf(b) || a.start - b.start) };
}

export function removeTrack<L extends Lane>(lane: L, id: number): L {
  const chordTracks = tracksOf(lane).filter((track) => track.id !== id);
  return { ...lane, chordTracks: chordTracks.length > 0 ? chordTracks : undefined, chords: lane.chords.filter((chord) => trackIdOf(chord) !== id) };
}

/** 長さを変えたあとなどに、コードを付け直す。 */
export function resequence<L extends Lane>(lane: L): L {
  return (lane.chordTracks ?? []).reduce((all, track) => putTrack(all, track, notesOf(all, track.id)), lane);
}

/** ノートを置く。重なったノートは、重ならない所だけを残す。 */
export function layNote<N extends ChordNote>(notes: readonly N[], added: N): N[] {
  const end = added.start + added.length;
  const rest = notes.flatMap((note): N[] => {
    const noteEnd = note.start + note.length;
    if (noteEnd <= added.start || end <= note.start) return [note];
    if (note.start < added.start) return [{ ...note, length: added.start - note.start }];
    if (noteEnd <= end) return [];
    // 頭を切ったら、打ち込んだ音は鳴る場所を変えない
    const cut = end - note.start;
    const hits = note.hits?.filter((hit) => hit.start >= cut).map((hit) => ({ ...hit, start: hit.start - cut }));
    return [{ ...note, start: end, length: noteEnd - end, ...(hits && { hits }) }];
  });
  return [...rest, added].sort((a, b) => a.start - b.start);
}

/** start のノートを動かすか、長さを変える。 */
export function moveNote<N extends ChordNote>(notes: readonly N[], start: number, next: ChordNote): N[] {
  const held = notes.find((note) => note.start === start);
  return held ? layNote(notes.filter((note) => note !== held), { ...held, ...next }) : [...notes];
}

/** ノートを押しただけで置くときの長さ。次のノートか、曲の終わりまでに収める。 */
export function roomFor(notes: readonly ChordNote[], start: number, steps: number): number {
  const next = Math.min(steps, ...notes.filter((note) => note.start > start).map((note) => note.start));
  return Math.min(CHORD_NOTE_LENGTH, next - start);
}

/** 進行の1回分のノートを、bars 小節までくり返す。はみ出す分は切る。 */
export function repeatNotes(once: { bars: number; notes: readonly ChordNote[] }, bars: number): ChordNote[] {
  const to = bars * STEPS_PER_BAR;
  return Array.from({ length: Math.ceil(bars / once.bars) }, (_, i) =>
    once.notes.map((note) => ({ ...note, start: note.start + i * once.bars * STEPS_PER_BAR })),
  )
    .flat()
    .filter(({ start }) => start < to)
    .map((note) => ({ ...note, length: Math.min(note.length, to - note.start) }));
}

/** ノートの並びがくり返しなら、1回分だけにする。 */
export function onceNotes(bars: 1 | 2 | 4 | 8, notes: readonly ChordNote[]): { bars: 1 | 2 | 4 | 8; notes: ChordNote[] } {
  for (const once of [1, 2, 4] as const) {
    if (once >= bars) break;
    const cut = { bars: once, notes: repeatNotes({ bars: once, notes }, once) };
    if (cut.notes.length > 0 && JSON.stringify(repeatNotes(cut, bars)) === JSON.stringify(notes)) return cut;
  }
  return { bars, notes: [...notes] };
}
