/** 高さの変化をならす速さ（秒）。指の動きには遅れず、段差の雑音は出ない長さ。 */
const GLIDE_SEC = 0.012;

export interface Bend {
  /** 上下のずれ（半音の数）。つないだ音がすべて、滑らかにこの高さへ移る。 */
  set(semitones: number): void;
  /** 音源の高さを、これに合わせる。鳴り終わったら外れる。 */
  attach(source: OscillatorNode | AudioBufferSourceNode): void;
}

/**
 * 手で弾いた音の高さを、まとめてずらす部品。
 * 古いブラウザの AudioBufferSourceNode には detune がないことがあるので、波形の音は playbackRate でずらす。
 */
export function createBend(ctx: BaseAudioContext): Bend {
  const constant = () => {
    const source = ctx.createConstantSource();
    source.offset.value = 0;
    source.start();
    return source;
  };
  const cents = constant();
  /** 速さの倍率から1を引いた値。もとの1に足される。 */
  const rate = constant();

  return {
    set(semitones) {
      const now = ctx.currentTime;
      cents.offset.setTargetAtTime(semitones * 100, now, GLIDE_SEC);
      rate.offset.setTargetAtTime(2 ** (semitones / 12) - 1, now, GLIDE_SEC);
    },
    attach(source) {
      const [from, param] = "playbackRate" in source ? [rate, source.playbackRate] : [cents, source.detune];
      from.connect(param);
      source.addEventListener("ended", () => from.disconnect(param));
    },
  };
}
