import { songSteps, type Song } from "../core/song";
import { createMixer } from "./graph";
import { stepSeconds } from "./timing";
import { playDrum, playNote } from "./voices";
import { encodeWav } from "./wav";

const SAMPLE_RATE = 44100;
const CHANNELS = 2;
/** 曲の終わりに足す余韻。一番長いキック（0.36秒）とコンプレッサーの遅れが収まる長さ。 */
export const TAIL_SEC = 0.4;

/** 曲をloops回くり返したWAVを作る。音色と音量の道筋は再生と同じ。 */
export async function renderSong(song: Song, loops = 1): Promise<Blob> {
  if (!Number.isInteger(loops) || loops < 1) {
    throw new RangeError("くり返しの回数は1以上の整数にしてください");
  }
  const step = stepSeconds(song.tempo);
  const totalSteps = songSteps(song);
  const seconds = loops * totalSteps * step + TAIL_SEC;
  const ctx = new OfflineAudioContext(CHANNELS, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const { drums, melody } = createMixer(ctx, song.volumes);

  for (let loop = 0; loop < loops; loop++) {
    const first = loop * totalSteps;
    for (const hit of song.drums) {
      playDrum(ctx, drums, hit.sound, (first + hit.step) * step);
    }
    for (const note of song.melody) {
      playNote(ctx, melody, note.pitch, (first + note.start) * step, note.length * step);
    }
  }

  const buffer = await ctx.startRendering();
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  return new Blob([encodeWav({ sampleRate: buffer.sampleRate, channels })], { type: "audio/wav" });
}
