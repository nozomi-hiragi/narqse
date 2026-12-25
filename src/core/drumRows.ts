// ドラムの行の出し入れ。行は曲に1組で、どのパターンでも同じ。
// 打ったドラムは音の種類で覚えているので、行の音を変えるときは、全部のパターンのドラムも変える。
import { DRUM_SOUNDS, sortDrums, type DrumHit, type DrumSound, type Song } from "./song";

/** 全部のパターンのドラムを変える。 */
function mapDrums(song: Song, change: (hits: readonly DrumHit[]) => DrumHit[]): Song {
  return {
    ...song,
    drums: sortDrums(change(song.drums)),
    otherPatterns: song.otherPatterns.map((p) => ({ ...p, drums: sortDrums(change(p.drums)) })),
  };
}

/** 全部のパターンで、その音が打ってある数。 */
export function countHits(song: Song, sound: DrumSound): number {
  return [song, ...song.otherPatterns].reduce((sum, p) => sum + p.drums.filter((hit) => hit.sound === sound).length, 0);
}

/** 打ってあるのに行がない音の行を、下に足す。ドラムを書いたあとに通す。 */
export function withDrumRows(song: Song): Song {
  const used = new Set([song, ...song.otherPatterns].flatMap((p) => p.drums.map((hit) => hit.sound)));
  const missing = DRUM_SOUNDS.filter((sound) => used.has(sound) && !song.drumRows.includes(sound));
  return missing.length > 0 ? { ...song, drumRows: [...song.drumRows, ...missing] } : song;
}

/** 一番下に行を足す。もうある音なら、そのまま。 */
export function addDrumRow(song: Song, sound: DrumSound): Song {
  return song.drumRows.includes(sound) ? song : { ...song, drumRows: [...song.drumRows, sound] };
}

/** 行と、そこに打ったドラムを、全部のパターンから消す。最後の1行は消さない。 */
export function removeDrumRow(song: Song, sound: DrumSound): Song {
  if (!song.drumRows.includes(sound) || song.drumRows.length === 1) return song;
  return {
    ...mapDrums(song, (hits) => hits.filter((hit) => hit.sound !== sound)),
    drumRows: song.drumRows.filter((row) => row !== sound),
  };
}

/** 行の音を変える。打った位置はそのまま残る。to の行がもうあれば、2つの行の音を入れ替える。 */
export function changeDrumRow(song: Song, from: DrumSound, to: DrumSound): Song {
  if (from === to || !song.drumRows.includes(from)) return song;
  const swap = (sound: DrumSound) => (sound === from ? to : sound === to ? from : sound);
  return {
    ...mapDrums(song, (hits) => hits.map((hit) => ({ ...hit, sound: swap(hit.sound) }))),
    drumRows: song.drumRows.map(swap),
  };
}
