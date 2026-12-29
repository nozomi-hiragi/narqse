// コードの段。コードはキーの中の番号で覚え、名前と鳴らす高さは、その場所のキーから決める。
import { chordNameByDegree, chordOfDegree, chordPitches } from "../live/chords";
import { fillBeat, strikesOf } from "./chordBeats";
import { linkNotes, tieEarly } from "./chordLinks";
import { keyAt, majorRootOf } from "./keys";
import { patternSteps, PITCHES, STEPS_PER_BAR, type ChordBlock, type ChordHit, type ChordTrack, type Note, type Pattern, type Pitch } from "./song";

type Lane = Pick<Pattern, "keys" | "chords">;
type PlayedLane = Lane & Pick<Pattern, "chordTracks" | "bars" | "headCut" | "tailCut">;

export interface NamedChord extends ChordBlock {
  name: string;
  pitches: readonly Pitch[];
}

/** コードに、名前と鳴らす高さを付ける。コードの途中で転調しても、鳴り始めのキーのまま。 */
export const namedChords = ({ keys, chords }: Lane): NamedChord[] =>
  chords.map((chord) => {
    const root = majorRootOf(keyAt(keys, chord.start));
    return { ...chord, name: chordNameByDegree(chord, root), pitches: chordPitches(chordOfDegree(chord, root)) };
  });

/** コードの中で鳴らす音。打ち込みがなければ、コードかトラックの刻みから作る。 */
export function hitsOf(chord: NamedChord, track?: Pick<ChordTrack, "style" | "beat">): readonly ChordHit[] {
  const { hits, pitches, length, bass } = chord;
  if (hits) return hits;
  const { beat, style = "hold" } = chord.style || chord.beat ? chord : (track ?? {});
  if (beat) return fillBeat(beat.hits, beat.length, length);
  const strikes = strikesOf(style, pitches.length, bass !== undefined, length);
  return style === "hold" ? strikes : fillBeat(strikes, STEPS_PER_BAR, length);
}

type Tone = Pick<ChordHit, "tone" | "octave">;
/** 打ち込んだ音の高さ。音の数が少ないコードに替わったら、頭の音へ戻る。 */
export function hitPitch({ pitches }: NamedChord, { tone, octave }: Tone): Pitch | undefined {
  return PITCHES[PITCHES.indexOf(pitches[tone % pitches.length]!) + octave * 12];
}
/** 打ち込める行。コードの何番目の音かを、高いほうから3オクターブ分。音の一番多いコードに合わせる。 */
export function trackRows(chords: readonly NamedChord[]): Tone[] {
  const most = Math.max(0, ...chords.map(({ pitches }) => pitches.length));
  return [1, 0, -1].flatMap((octave) => Array.from({ length: most }, (_, i) => ({ tone: most - 1 - i, octave })));
}

/** すぐ後ろに続くコードの番目。曲の終わりまであるコードは、同じトラックの頭のコードへ続く。なければ -1。 */
export function nextIndex(chords: readonly ChordBlock[], i: number, steps: number): number {
  const { start, length, track = 0 } = chords[i]!;
  const end = (start + length) % steps;
  return chords.findIndex((chord) => (chord.track ?? 0) === track && chord.start === end);
}

/** コード1つの終わりに入っているつなぎと、そこで鳴る音。 */
export interface LaneLink {
  chord: ChordBlock;
  start: number;
  length: number;
  /** 直した音の高さの基準。次のコードのルート。 */
  base: number;
  notes: readonly Note[];
}
interface PlayedChords {
  keys: Lane["keys"];
  chordTracks: PlayedLane["chordTracks"];
  steps: number;
  notes: readonly Note[];
  links: readonly LaneLink[];
}
const playedCache = new WeakMap<Lane["chords"], PlayedChords>();

/** コードを、トラックの弾き方とつなぎで鳴らす音符にする。 */
export const chordLaneNotes = (lane: PlayedLane): readonly Note[] => playChords(lane).notes;
/** 鳴るつなぎの全部。後ろにコードが続かないものは入らない。 */
export const laneLinks = (lane: PlayedLane): readonly LaneLink[] => playChords(lane).links;

/** 再生中に何度も呼ばれるので、変わるまで覚えておく。 */
function playChords(lane: PlayedLane): PlayedChords {
  const { keys, chords, chordTracks } = lane;
  const steps = patternSteps(lane);
  const cached = playedCache.get(chords);
  if (cached?.keys === keys && cached.chordTracks === chordTracks && cached.steps === steps) return cached;
  const played = namedChords(lane).map((chord) => {
    const track = chordTracks?.find(({ id }) => id === (chord.track ?? 0));
    const key = majorRootOf(keyAt(keys, chord.start));
    const notes: readonly Note[] = hitsOf(chord, track)
      .filter((hit) => hit.start < chord.length)
      .flatMap((hit) => {
        const pitch = hitPitch(chord, hit);
        return pitch ? [{ pitch, start: chord.start + hit.start, length: Math.min(hit.length, chord.length - hit.start) }] : [];
      });
    return { chord, key, root: chordOfDegree(chord, key).root, notes };
  });
  const links: LaneLink[] = [];
  // 先取りは次のコードの頭の音とつながるので、次のコードのつなぎが済んでいるように、後ろから置き換えていく
  const plain = played.map((each) => ({ ...each }));
  for (let i = played.length - 1; i >= 0; i--) {
    const now = played[i]!;
    const { link } = now.chord;
    const next = link ? nextIndex(chords, i, steps) : -1;
    if (!link || next < 0) continue;
    const to = played[next]!;
    const { kept, moving, heard, start, length, base } = linkNotes(plain[i]!, plain[next]!, link);
    links.unshift({ chord: now.chord, start, length, base, notes: heard });
    // 曲の終わりから頭へは、のばしたまま続けられないので、頭でもう一度鳴らす
    const tied = link.kind === "early" && next > i ? tieEarly(moving, to.notes, to.chord.start) : { moving, next: to.notes };
    now.notes = [...kept, ...tied.moving];
    if (next > i) to.notes = tied.next;
  }
  const notes = played.flatMap((each) => each.notes);
  const result = { keys, chordTracks, steps, notes, links };
  playedCache.set(chords, result);
  return result;
}

/** 頭から to ステップまでに収める。 */
export function cutChords(chords: readonly ChordBlock[], to: number): ChordBlock[] {
  return chords
    .filter((chord) => chord.start < to)
    .map((chord) => ({ ...chord, length: Math.min(chord.length, to - chord.start) }));
}
