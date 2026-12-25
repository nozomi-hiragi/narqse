import { curve } from "./curves";

/** これより大きい音から、少しずつ下げ始める（dB）。 */
const THRESHOLD_DB = -17;
/** 下げ方がなめらかに強くなる幅（dB）。 */
const KNEE_DB = 10;
const RATIO = 4;
/** 下げた分を埋めるために、全体を持ち上げる大きさ（dB）。 */
const MAKEUP_DB = 3;
/** 測れる大きさの上限。 */
const LEVEL_RANGE = 8;

/** 急に大きくなった音に追いつく速さと、下げたあとにゆっくり戻る速さ（Hz）。 */
const FAST_HZ = 20;
const SLOW_HZ = 1.5;
/** ゆっくりの方は山がなまるので、その分を足す。 */
const SLOW_GAIN = 1.8;
/** 測るのが遅れる分だけ、音の方も少し待たせる。 */
const LOOK_AHEAD_SEC = 0.005;

const MAKEUP = 10 ** (MAKEUP_DB / 20);

/** 測った大きさに合う音量。 */
export function compressGain(level: number): number {
  const over = 20 * Math.log10(Math.max(level, 1e-6)) - THRESHOLD_DB;
  const slope = 1 - 1 / RATIO;
  const cut = over <= 0 ? 0 : over < KNEE_DB ? (slope * over ** 2) / (2 * KNEE_DB) : slope * (over - KNEE_DB / 2);
  return 10 ** ((MAKEUP_DB - cut) / 20);
}

/**
 * 全体のまとめ役。音の大きさを測り、大きい所の音量を下げてそろえる。入口を返す。
 * DynamicsCompressorNode は使わない。Firefoxではドラムを強くつぶし、小さくこもった音になるため。
 * ここで使う部品は、どのブラウザでも同じ計算になる。
 */
export function createCompressor(ctx: BaseAudioContext, out: AudioNode): AudioNode {
  const gain = (value: number) => {
    const node = ctx.createGain();
    node.gain.value = value;
    return node;
  };
  const shaper = (shape: (x: number) => number) => {
    const node = ctx.createWaveShaper();
    node.curve = curve(shape);
    return node;
  };
  const follower = (hz: number) => {
    const node = ctx.createBiquadFilter();
    node.type = "lowpass";
    node.frequency.value = hz;
    node.Q.value = -3; // dB。山を作らずに、なめらかに追う
    return node;
  };

  const input = gain(1);
  const wait = ctx.createDelay(0.1);
  // サンプルの間の値だと、前後の平均になって高い音が減る
  wait.delayTime.value = Math.round(LOOK_AHEAD_SEC * ctx.sampleRate) / ctx.sampleRate;
  const volume = gain(MAKEUP);
  input.connect(wait).connect(volume).connect(out);

  // 大きさは左右の平均で測り、左右を同じだけ下げる
  const level = gain(1);
  level.channelCount = 1;
  level.channelCountMode = "explicit";
  input.connect(gain(1 / LEVEL_RANGE)).connect(shaper(Math.abs)).connect(level);
  const fast = follower(FAST_HZ);
  const slow = gain(SLOW_GAIN);
  level.connect(fast);
  level.connect(follower(SLOW_HZ)).connect(slow);

  // 2つのうち大きい方を使う: max(a, b) = (a + b + |a - b|) / 2
  const larger = gain(0.5);
  fast.connect(larger);
  slow.connect(larger);
  const difference = gain(1);
  fast.connect(difference);
  slow.connect(gain(-1)).connect(difference);
  difference.connect(shaper(Math.abs)).connect(larger);

  // 無音のときに0になるように、持ち上げた音量からの差を足す
  larger.connect(shaper((x) => (x <= 0 ? 0 : compressGain(x * LEVEL_RANGE) - MAKEUP))).connect(volume.gain);
  return input;
}
