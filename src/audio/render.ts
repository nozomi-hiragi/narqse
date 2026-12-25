import { songSteps, type Song } from "../core/song";
import { createMixer, effectTailSec } from "./graph";
import { stepSeconds } from "./timing";
import { playDrum, playNote, playRecording, toAudioBuffer } from "./voices";
import { recordingLibrary, type RecordedAudio } from "../storage/recordings";
import { encodeWav } from "./wav";

const SAMPLE_RATE = 44100;
const CHANNELS = 2;
/** 曲の終わりに足す余韻。一番長いキック（0.36秒）とコンプレッサーの遅れが収まる長さ。 */
export const TAIL_SEC = 0.4;

/**
 * 曲をloops回くり返したWAVを作る。音色と音量の道筋は再生と同じ。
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
  const audio = song.recording ? await loadRecording(song.recording.id) : undefined;
  if (song.recording && !audio) {
    throw new Error("録音の音が見つかりません。録音を消すか、録り直してください");
  }
  const step = stepSeconds(song.tempo);
  const totalSteps = songSteps(song);
  const seconds = loops * totalSteps * step + TAIL_SEC + effectTailSec(song);
  const ctx = new OfflineAudioContext(CHANNELS, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const { drums, melody, recording } = createMixer(ctx, song);
  const buffer = audio && toAudioBuffer(ctx, audio);
  const loopSeconds = totalSteps * step;

  for (let loop = 0; loop < loops; loop++) {
    const first = loop * totalSteps;
    if (buffer) {
      playRecording(ctx, recording, buffer, loop * loopSeconds).endAt((loop + 1) * loopSeconds);
    }
    for (const hit of song.drums) {
      playDrum(ctx, drums, hit.sound, (first + hit.step) * step);
    }
    for (const note of song.melody) {
      playNote(ctx, melody, note.pitch, (first + note.start) * step, note.length * step, song.melodySound);
    }
  }

  const rendered = await ctx.startRendering();
  const channels = Array.from({ length: rendered.numberOfChannels }, (_, i) => rendered.getChannelData(i));
  return new Blob([encodeWav({ sampleRate: rendered.sampleRate, channels })], { type: "audio/wav" });
}
