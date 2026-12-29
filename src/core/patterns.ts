// パターンの出し入れ。選んでいるパターンの中身は曲の bars / drums / keys / chords / melody / bass にあり、
// ほかは otherPatterns に記号の順で置く。
import { PATTERN_IDS, type Pattern, type PatternId, type Song } from "./song";
import type { PlayMode } from "./types";

export function selectedPattern(song: Song): Pattern {
  const { patternId: id, patternName: name, bars, headCut, tailCut, firstBar, drums, keys, chords, chordTracks, melody, bass } = song;
  return { id, name, bars, headCut, tailCut, firstBar, drums, keys, chords, chordTracks, melody, bass };
}

const byId = (a: Pattern, b: Pattern) => a.id.localeCompare(b.id);

/** 全部のパターンを、記号の順に返す。 */
export function allPatterns(song: Song): Pattern[] {
  return [selectedPattern(song), ...song.otherPatterns].sort(byId);
}

export function patternOf(song: Song, id: PatternId): Pattern | undefined {
  return id === song.patternId ? selectedPattern(song) : song.otherPatterns.find((p) => p.id === id);
}

export function hasPattern(song: Song, id: PatternId): boolean {
  return patternOf(song, id) !== undefined;
}

/** パターンか並びを増やしているか。していなければ、画面も再生も1つだけのときと同じ。 */
export function isArranged(song: Song): boolean {
  return song.otherPatterns.length > 0 || song.arrangement.length > 1;
}

export function effectiveMode(mode: PlayMode, song: Song): PlayMode {
  return isArranged(song) ? mode : "pattern";
}

/** patterns を曲に入れ、id を選ぶ。 */
function place(song: Song, patterns: readonly Pattern[], id: PatternId): Song {
  const { name, bars, headCut, tailCut, firstBar, drums, keys, chords, chordTracks, melody, bass } = patterns.find((p) => p.id === id)!;
  return {
    ...song,
    bars,
    headCut,
    tailCut,
    firstBar,
    drums,
    keys,
    chords,
    chordTracks,
    melody,
    bass,
    patternId: id,
    patternName: name,
    otherPatterns: patterns.filter((p) => p.id !== id).sort(byId),
  };
}

export function selectPattern(song: Song, id: PatternId): Song {
  if (id === song.patternId || !hasPattern(song, id)) return song;
  return place(song, allPatterns(song), id);
}

/** 空いている最初の記号でパターンを足して、選ぶ。空きがなければそのまま。 */
export function addPattern(song: Song, copy: boolean, name = ""): Song {
  const id = PATTERN_IDS.find((candidate) => !hasPattern(song, candidate));
  if (!id) return song;
  const source = selectedPattern(song);
  const added = copy ? { ...source, id, name } : { id, name, bars: source.bars, headCut: source.headCut, tailCut: source.tailCut, firstBar: source.firstBar, drums: {}, keys: source.keys, chords: [], melody: [], bass: [] };
  return place(song, [...allPatterns(song), added], id);
}

export function renamePattern(song: Song, id: PatternId, name: string): Song {
  if (id === song.patternId) return { ...song, patternName: name };
  return { ...song, otherPatterns: song.otherPatterns.map((p) => (p.id === id ? { ...p, name } : p)) };
}

/** 並びと録音からも外す。最後の1つは消さない。 */
export function removePattern(song: Song, id: PatternId): Song {
  const patterns = allPatterns(song);
  const index = patterns.findIndex((p) => p.id === id);
  if (index < 0 || patterns.length === 1) return song;
  const rest = patterns.filter((p) => p.id !== id);
  const selected = id === song.patternId ? rest[Math.max(0, index - 1)]!.id : song.patternId;
  const arrangement = song.arrangement.filter((entry) => entry !== id);
  return {
    ...place(song, rest, selected),
    arrangement: arrangement.length > 0 ? arrangement : [selected],
    recording: song.recording && (song.recording.pattern ?? "A") === id ? null : song.recording,
  };
}

/**
 * 元に戻す・やり直すときに開くパターンを決める。
 * 中身が変わるパターンがあればそれを見せ、なければ今開いているままにする。
 */
export function keepView(restored: Song, current: Song): Song {
  const changed = allPatterns(restored).filter(
    (p) => JSON.stringify(p) !== JSON.stringify(patternOf(current, p.id)),
  );
  const shown = changed.find((p) => p.id === current.patternId) ?? changed[0];
  return selectPattern(restored, shown?.id ?? current.patternId);
}
