// 曲の頭と終わりを動かす。
import { cutChords } from "./chordLane";
import { firstBarStep, fromOf, notesOf, resequence, withFrom } from "./chordTracks";
import { mapHits } from "./drumRows";
import { BARS_MAX, patternSteps, songSteps, sortNotes, startPhase, STEPS_PER_BAR, stretch, type Bars, type Length, type Song } from "./song";

/** パターンの終わりの側で、長さを変える。長くするとき、fill が repeat なら今の中身をくり返して埋める。 */
export function resizeTo(song: Song, length: Length, fill: "repeat" | "empty"): Song {
  const from = songSteps(song);
  const to = patternSteps(length);
  if (from === to) return song;
  const offsets = fill === "repeat" && to > from ? Array.from({ length: Math.ceil(to / from) }, (_, i) => i * from) : [0];
  const resize = (notes: Song["melody"]) =>
    sortNotes(offsets.flatMap((offset) => notes.map((n) => ({ ...n, start: n.start + offset }))))
      .filter((n) => n.start < to)
      .map((n) => ({ ...n, length: Math.min(n.length, to - n.start) }));
  return resequence({
    ...song,
    ...length,
    drums: mapHits(song.drums, (steps) =>
      offsets.flatMap((offset) => steps.map((step) => step + offset)).filter((step) => step < to),
    ),
    // キーが1つなら、のばした所へもそのまま続く
    keys: (song.keys.length > 1 ? offsets : [0])
      .flatMap((offset) => song.keys.map((key) => ({ ...key, start: key.start + offset })))
      .filter((key) => key.start < to),
    chords: cutChords(offsets.flatMap((offset) => song.chords.map((c) => ({ ...c, start: c.start + offset }))), to),
    melody: resize(song.melody),
    bass: resize(song.bass),
  });
}

/** 1小節目より前の小節を除いて数えた長さで need を決め、前の小節を足した長さを返す。 */
export function barsAfter(song: Song, need: (bars: Bars) => Bars): Bars {
  const before = Math.min(song.bars - 1, Math.ceil(Math.max(0, -startPhase(song)) / STEPS_PER_BAR));
  return Math.min(BARS_MAX, before + need(song.bars - before));
}

/** 最後の小節の終わりまで使って、bars 小節にする。頭の印は動かさない。 */
export const resizePattern = (song: Song, bars: Bars, fill: "repeat" | "empty") =>
  resizeTo(song, { bars, headCut: song.headCut, tailCut: undefined }, fill);

/** キーを後ろへ by ずらす。頭より前になったキーのうち、最後のものが頭のキーになる。 */
function shiftKeys(keys: Song["keys"], by: number): Song["keys"] {
  const first = keys.findLast(({ start }) => start + by <= 0) ?? keys[0]!;
  return [{ ...first, start: 0 }, ...keys.filter((key) => key !== first && key.start + by > 0).map((key) => ({ ...key, start: key.start + by }))];
}

/** 曲の頭を by ステップだけ外へ動かす（負なら内へ）。足した所は空。消した所から始まる音は、またいでいても消える。 */
export function moveStart(song: Song, by: number): Song {
  const length = stretch(song, { start: by });
  if (by === 0 || !length) return song;
  const move = <T extends { start: number }>(items: readonly T[]) =>
    items.filter(({ start }) => start + by >= 0).map((item) => ({ ...item, start: item.start + by }));
  const { recording } = song;
  const sung = recording && (recording.pattern ?? "A") === song.patternId;
  return {
    ...song,
    ...length,
    drums: mapHits(song.drums, (steps) => steps.filter((step) => step + by >= 0).map((step) => step + by)),
    keys: shiftKeys(song.keys, by),
    // 残ったノートのコードは変えないように、1小節目から後ろで消えた分だけ、始める番号を進める
    ...dropChords(song, move(song.chords), by),
    melody: move(song.melody),
    bass: move(song.bass),
    ...(sung && { recording: { ...recording, start: (recording.start ?? 0) + by || undefined } }),
  };
}

/** 頭か終わりを小節の途中にしていても、change には小節の頭から終わりまである曲を渡し、あとで同じ所を切る。 */
export function inWholeBars(song: Song, change: (song: Song) => Song): Song {
  const { headCut = 0, tailCut = 0 } = song;
  if (headCut === 0 && tailCut === 0) return change(song);
  const { bars } = song;
  const whole = resizeTo(moveStart(song, headCut), { bars, headCut: undefined, tailCut: undefined }, "empty");
  const changed = change(whole);
  const cut = moveStart(changed, -headCut);
  // 長くなったときは、終わりは切らない
  return changed.bars === bars && tailCut > 0 ? resizeTo(cut, { bars, headCut: song.headCut, tailCut }, "empty") : cut;
}

/** 1小節目から後ろのノートが消えたトラックは、始める番号をその数だけ進めて、残ったノートに同じコードが付くようにする。 */
function dropChords(song: Song, chords: Song["chords"], by: number): Pick<Song, "chords" | "chordTracks"> {
  if (by > 0 || !song.chordTracks) return { chords, chordTracks: song.chordTracks };
  const chordTracks = song.chordTracks.map((track) => {
    const gone = notesOf(song, track.id).filter(({ start }) => start >= firstBarStep(song) && start + by < 0).length;
    return gone === 0 ? track : withFrom(track, fromOf(track) + gone);
  });
  return { chords, chordTracks };
}
