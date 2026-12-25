import type { Song } from "../core/song";

export interface Mixer {
  master: GainNode;
  drums: GainNode;
  melody: GainNode;
  recording: GainNode;
}

/**
 * 各トラックのGain → masterのGain → DynamicsCompressor → 出力。
 * 再生と書き出しで音量が変わらないように、両方がこれを使う。
 */
export function createMixer(ctx: BaseAudioContext, volumes: Song["volumes"]): Mixer {
  const compressor = ctx.createDynamicsCompressor();
  compressor.connect(ctx.destination);
  const gain = (volume: number, out: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = volume / 100;
    node.connect(out);
    return node;
  };
  const master = gain(volumes.master, compressor);
  return {
    master,
    drums: gain(volumes.drums, master),
    melody: gain(volumes.melody, master),
    recording: gain(volumes.recording, master),
  };
}
