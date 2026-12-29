// コードの段のトラック。トラックごとに進行を1つ持ち、1小節目のノートから順に、くり返しながらコードを付ける。1小節目より前は、進行の終わりからさかのぼる。
import { startPhase, STEPS_PER_BAR, type ChordBlock, type ChordHit, type ChordLink, type ChordTrack, type Pattern, type Song, type TrackChord } from "./song";

type Lane = Pick<Pattern, "chords" | "chordTracks" | "headCut" | "firstBar">;
/** 1小節目が始まるステップ。曲が1小節目か、その後ろから始まるなら0。 */
export const firstBarStep = (lane: Pick<Pattern, "headCut" | "firstBar">): number => Math.max(0, -startPhase(lane));
const mod = (at: number, count: number) => ((at % count) + count) % count;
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

/** 1小節目の最初のノートに付ける、進行の何番目か（1から）。 */
export const fromOf = ({ from = 1, progression }: ChordTrack): number => (progression.length > 0 ? mod(from - 1, progression.length) + 1 : 1);
/** 始める番号を変えたトラック。1番目なら書かない。 */
export const withFrom = (track: ChordTrack, from: number): ChordTrack => {
  const next = fromOf({ ...track, from });
  return { ...track, from: next === 1 ? undefined : next };
};

/** ノートに、順にコードを付ける。first（1小節目が始まるステップ）からが進行の頭で、その前は逆にさかのぼる。 */
export function sequence<N extends ChordNote>(track: ChordTrack, notes: readonly N[], first: number): (N & ChordBlock)[] {
  const { length } = track.progression;
  if (length === 0) return [];
  const skip = fromOf(track) - 1 - notes.filter(({ start }) => start < first).length;
  return [...notes]
    .sort((a, b) => a.start - b.start)
    .map((note, i) => ({ ...note, ...track.progression[mod(i + skip, length)]!, ...(track.id > 0 && { track: track.id }) }));
}

export const notesOf = ({ chords }: Lane, id: number): ChordNote[] =>
  chords.filter((chord) => trackIdOf(chord) === id).map(({ start, length, style, beat, hits, link }) => ({ start, length, ...(style && { style }), ...(beat && { beat }), ...(hits && { hits }), ...(link && { link }) }));

/** トラックの中身を替える。id のトラックがなければ、下に足す。 */
export function putTrack<L extends Lane>(lane: L, track: ChordTrack, notes: readonly ChordNote[]): L {
  const tracks = tracksOf(lane);
  const chordTracks = tracks.some(({ id }) => id === track.id) ? tracks.map((each) => (each.id === track.id ? track : each)) : [...tracks, track];
  const chords = [...lane.chords.filter((chord) => trackIdOf(chord) !== track.id), ...sequence(track, notes, firstBarStep(lane))];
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

/** 読み込んだ曲のうち、1小節目より前があるパターンのコードを付け直す。前は曲の頭から数えていたため。 */
export function anchorChords(song: Song): Song {
  const anchor = <L extends Lane>(lane: L) => (startPhase(lane) < 0 ? resequence(lane) : lane);
  return { ...anchor(song), otherPatterns: song.otherPatterns.map(anchor) };
}

/** 進行の1回分の置き方を、1小節目に頭を合わせて、曲の前にも後ろにもくり返す。はみ出す分は切る。 */
export function layPasses(once: { steps: number; notes: readonly ChordNote[] }, lane: Pick<Pattern, "headCut" | "firstBar">, steps: number): ChordNote[] {
  const phase = startPhase(lane);
  // 1小節目の途中か後ろから始まる曲は、最初の小節の頭に合わせる
  const first = phase < 0 ? -phase : -(phase % STEPS_PER_BAR);
  const laid: ChordNote[] = [];
  for (let offset = first - Math.ceil(Math.max(0, first) / once.steps) * once.steps; offset < steps; offset += once.steps) {
    for (const note of once.notes) {
      const start = Math.max(0, note.start + offset);
      const cut = start - note.start - offset;
      const length = Math.min(steps, note.start + offset + note.length) - start;
      if (length <= 0) continue;
      const hits = note.hits?.filter((hit) => hit.start >= cut).map((hit) => ({ ...hit, start: hit.start - cut }));
      laid.push({ ...note, start, length, ...(hits && { hits }) });
    }
  }
  return laid;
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

/** 保存する進行の中身。1小節目から後ろを、始める番号が頭に来る形で取り出す。 */
export function savedPass(song: Song, track: ChordTrack): { progression: TrackChord[]; bars: number; notes: ChordNote[] } {
  const all = notesOf(song, track.id);
  const first = firstBarStep(song);
  const after = all.filter(({ start }) => start >= first);
  const skip = fromOf(track) - 1;
  const progression = [...track.progression.slice(skip), ...track.progression.slice(0, skip)];
  if (first === 0 || after.length === 0) {
    const { headCut = 0 } = song;
    return { progression, ...onceNotes(song.bars, all.map((note) => ({ ...note, start: note.start + headCut }))) };
  }
  return { progression, ...onceNotes(song.bars - Math.ceil(first / STEPS_PER_BAR), after.map((note) => ({ ...note, start: note.start - first }))) };
}

/** ノートの並びがくり返しなら、1回分だけにする。 */
export function onceNotes(bars: number, notes: readonly ChordNote[]): { bars: number; notes: ChordNote[] } {
  for (const once of [1, 2, 4] as const) {
    if (once >= bars) break;
    if (bars % once !== 0) continue;
    const cut = { bars: once, notes: repeatNotes({ bars: once, notes }, once) };
    if (cut.notes.length > 0 && JSON.stringify(repeatNotes(cut, bars)) === JSON.stringify(notes)) return cut;
  }
  return { bars, notes: [...notes] };
}
