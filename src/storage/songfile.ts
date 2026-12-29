// 曲を1つのファイル（.narqse.json）にする。声の録音も中に入れる。
import { anchorChords } from "../core/chordTracks";
import { z } from "zod";
import { fillMissingSongFields, songSchema, type Song } from "../core/song";
import type { RecordedAudio } from "./recordings";

export const FILE_EXTENSION = ".narqse.json";
/** これより大きいファイルは読まない。録音は長くても1分なので、十分に収まる。 */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const NAME_MAX = 50;
const FORMAT = "narqse-song";
const MAX_RECORDING_SEC = 101;

const fileSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  name: z.string(),
  song: z.unknown(),
  /** 録音の音。16ビット、モノラル、リトルエンディアンを base64 にしたもの。 */
  audio: z.object({ sampleRate: z.int().min(3000).max(384000), pcm16: z.base64() }).optional(),
});

export interface SongFile {
  name: string;
  song: Song;
  audio?: RecordedAudio;
}

function encodeSamples(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767), true);
  }
  let binary = "";
  // 一度に渡すと引数が多すぎるので、区切って変換する
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function decodeSamples(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  if (binary.length % 2 !== 0) throw new Error("ファイルが壊れています（録音の音が欠けています）");
  const samples = new Float32Array(binary.length / 2);
  for (let i = 0; i < samples.length; i++) {
    const value = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
    samples[i] = ((value << 16) >> 16) / 32767;
  }
  return samples;
}

/** audio が無い録音は、指す先のないまま持ち出さないように外す。 */
export function writeSongFile({ name, song, audio }: SongFile): string {
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    name,
    song: audio && song.recording ? song : { ...song, recording: null },
    audio: audio && song.recording ? { sampleRate: audio.sampleRate, pcm16: encodeSamples(audio.samples) } : undefined,
  });
}

/** 読めないときは、理由を日本語にして投げる。 */
export function readSongFile(text: string): SongFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("ファイルが壊れているか、曲のファイルではありません");
  }
  const file = fileSchema.safeParse(data);
  if (!file.success) throw new Error("ファイルが壊れているか、Narqseの曲のファイルではありません");
  const song = songSchema.safeParse(fillMissingSongFields(file.data.song));
  if (!song.success) throw new Error("ファイルの中の曲が壊れているため、読み込めません");
  const { audio } = file.data;
  if (!audio || !song.data.recording) return { name: file.data.name, song: anchorChords(song.data) };
  const samples = decodeSamples(audio.pcm16);
  if (samples.length === 0 || samples.length > audio.sampleRate * MAX_RECORDING_SEC) {
    throw new Error("ファイルの中の録音の長さが正しくありません");
  }
  return { name: file.data.name, song: anchorChords(song.data), audio: { sampleRate: audio.sampleRate, samples } };
}
