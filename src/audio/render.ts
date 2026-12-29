import { patternSteps, type Pattern, type Song } from "../core/song";
import { chordLaneNotes } from "../core/chordLane";
import { drumHits } from "../core/drumRows";
import { patternOf, selectedPattern } from "../core/patterns";
import { createMixer, effectTailSec } from "./graph";
import { stepSeconds } from "./timing";
import { createDrums, DRUM_MAX_SEC, drumSeconds, playNote, playRecording, toAudioBuffer } from "./voices";
import { recordingLibrary, type RecordedAudio } from "../storage/recordings";
import { encodeWav } from "./wav";

const SAMPLE_RATE = 44100;
const CHANNELS = 2;
/** 曲の終わりに足す余韻。ドラムと、まとめ役の遅れが収まる長さ。長いドラムがある曲は、その分延ばす。 */
export const TAIL_SEC = DRUM_MAX_SEC + 0.05;

/** 書き出せる長さの上限。これより長いと、ブラウザのメモリが足りなくなることがある。 */
export const MAX_EXPORT_SEC = 10 * 60;

/** WAVにするパターンの列。並びが2つ以上あれば曲全体を1回、そうでなければ選んでいるパターンをloops回。 */
export function exportSections(song: Song, loops: number): Pattern[] {
  if (song.arrangement.length >= 2) return song.arrangement.map((id) => patternOf(song, id)!);
  return Array.from({ length: loops }, () => selectedPattern(song));
}

/**
 * 曲全体、またはパターンをloops回くり返したWAVを作る。音色と音量の道筋は再生と同じ。
 * 録音がある曲は、保存してある音を loadRecording で読む。
 */
export async function renderSong(
  song: Song,
  loops = 1,
  loadRecording: (id: string) => Promise<RecordedAudio | undefined> = (id) => recordingLibrary.load(id),
): Promise<Blob> {
  if (!Number.isInteger(loops) || loops < 1) {
    throw new RangeError("くり返しの回数は1以上の整数にしてください");
  }
  const step = stepSeconds(song.tempo);
  const sections = exportSections(song, loops);
  const total = sections.reduce((sum, section) => sum + patternSteps(section), 0) * step;
  if (total > MAX_EXPORT_SEC) {
    throw new Error(
      `曲が長すぎます（約${Math.ceil(total / 60)}分）。書き出せるのは${MAX_EXPORT_SEC / 60}分までです。並びを短くするか、テンポを上げてください`,
    );
  }
  // 並びを通すときは、録ったパターンの所だけで録音を鳴らす
  const recorded = song.arrangement.length >= 2 ? (song.recording?.pattern ?? "A") : null;
  const needed = song.recording && (recorded === null || sections.some((section) => section.id === recorded));
  const audio = needed ? await loadRecording(song.recording!.id) : undefined;
  if (needed && !audio) {
    throw new Error("録音の音が見つかりません。録音を消すか、録り直してください");
  }
  const longest = Math.max(DRUM_MAX_SEC, ...sections.flatMap((section) => drumHits(song, section).map((hit) => drumSeconds(hit.sound))));
  const seconds = total + TAIL_SEC + (longest - DRUM_MAX_SEC) + effectTailSec(song);
  const ctx = new OfflineAudioContext(CHANNELS, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const { drums, chords, bass, melody, recording } = createMixer(ctx, song);
  const buffer = audio && toAudioBuffer(ctx, audio);

  const at = (steps: number) => steps * step;
  const playDrum = createDrums();
  let first = 0;
  for (const section of sections) {
    const end = first + patternSteps(section);
    if (buffer && (recorded === null || section.id === recorded)) {
      // 録ったあとで曲の頭が動いていたら、始まる所もずれる
      const from = song.recording!.start ?? 0;
      playRecording(ctx, recording, buffer, at(first + Math.max(0, from)), at(Math.max(0, -from))).endAt(at(end));
    }
    // ハイハットを止め合えるように、打つ順に鳴らす
    for (const hit of drumHits(song, section)) {
      playDrum(ctx, drums, hit.sound, at(first + hit.step), hit.kit);
    }
    for (const note of chordLaneNotes(section)) {
      playNote(ctx, chords, note.pitch, at(first + note.start), note.length * step, song.melodySound);
    }
    for (const note of section.melody) {
      playNote(ctx, melody, note.pitch, at(first + note.start), note.length * step, song.melodySound);
    }
    for (const note of section.bass) {
      playNote(ctx, bass, note.pitch, at(first + note.start), note.length * step, song.bassSound);
    }
    first = end;
  }

  const rendered = await ctx.startRendering();
  const channels = Array.from({ length: rendered.numberOfChannels }, (_, i) => rendered.getChannelData(i));
  return new Blob([encodeWav({ sampleRate: rendered.sampleRate, channels })], { type: "audio/wav" });
}
