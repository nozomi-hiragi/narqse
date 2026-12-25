// ドラムの音の一覧。スマホの画面からも使うので、ほかの部品を読み込まない。

/**
 * 鳴らせる音の種類。番号（並び順）は、スマホとの伝文とキー配置の保存に使っている。
 * 並べ替えず、足すときは後ろに足す。
 */
export const DRUM_SOUNDS = [
  "kick", "snare", "hihat", "clap", "openhat", "tomhigh", "tommid", "tomlow", "rim", "crash", "ride", "cowbell", "shaker",
] as const;
export type DrumSound = (typeof DRUM_SOUNDS)[number];

export const DRUM_NAMES: Record<DrumSound, string> = {
  kick: "バスドラム",
  snare: "スネア",
  hihat: "ハイハット",
  clap: "クラップ",
  openhat: "開いたハイハット",
  tomhigh: "高いタム",
  tommid: "中くらいのタム",
  tomlow: "低いタム",
  rim: "リムショット",
  crash: "クラッシュ",
  ride: "ライド",
  cowbell: "カウベル",
  shaker: "シェイカー",
};

/** せまい所に出す短い名前。全角5文字まで。 */
export const DRUM_SHORT_NAMES: Record<DrumSound, string> = {
  ...DRUM_NAMES,
  openhat: "開ハット",
  tomhigh: "タム高",
  tommid: "タム中",
  tomlow: "タム低",
  rim: "リム",
};

/** 初めの行。行を選べなかった版の曲も、この4つで開く。 */
export const DEFAULT_DRUM_ROWS = ["kick", "snare", "hihat", "clap"] as const satisfies readonly DrumSound[];
