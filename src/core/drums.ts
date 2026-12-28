// ドラムの音の一覧。スマホの画面からも使うので、ほかの部品を読み込まない。

/**
 * 鳴らせる音の種類。番号（並び順）は、スマホとの伝文とキー配置の保存に使っている。
 * 並べ替えず、足すときは後ろに足す。
 */
export const DRUM_SOUNDS = [
  "kick", "snare", "hihat", "clap", "openhat", "tomhigh", "tommid", "tomlow", "rim", "crash", "ride", "cowbell", "shaker",
  "noise",
] as const;
export type DrumSound = (typeof DRUM_SOUNDS)[number];

/** 音の役割。画面で選ぶときのまとまり。 */
export const DRUM_ROLES = ["kick", "snare", "clap", "hihat", "tom", "cymbal", "percussion", "effect"] as const;
export type DrumRole = (typeof DRUM_ROLES)[number];
export const DRUM_ROLE_NAMES: Record<DrumRole, string> = {
  kick: "キック",
  snare: "スネア",
  clap: "クラップ",
  hihat: "ハイハット",
  tom: "タム",
  cymbal: "シンバル",
  percussion: "パーカッション",
  effect: "効果音",
};

interface DrumInfo {
  role: DrumRole;
  name: string;
  /** せまい所に出す短い名前。全角6文字まで。 */
  short: string;
  /** General MIDI のドラムの番号。決まった番号がない音はnull。 */
  midi: number | null;
}

/** 音ごとの決まりごと。曲には音の種類だけを書き、ここにあるものは書かない。 */
export const DRUM_INFO: Record<DrumSound, DrumInfo> = {
  kick: { role: "kick", name: "バスドラム", short: "バスドラム", midi: 36 },
  snare: { role: "snare", name: "スネア", short: "スネア", midi: 38 },
  rim: { role: "snare", name: "リムショット", short: "リム", midi: 37 },
  clap: { role: "clap", name: "クラップ", short: "クラップ", midi: 39 },
  hihat: { role: "hihat", name: "ハイハット", short: "ハイハット", midi: 42 },
  openhat: { role: "hihat", name: "開いたハイハット", short: "ハット開き", midi: 46 },
  tomhigh: { role: "tom", name: "高いタム", short: "高いタム", midi: 50 },
  tommid: { role: "tom", name: "中くらいのタム", short: "中のタム", midi: 47 },
  tomlow: { role: "tom", name: "低いタム", short: "低いタム", midi: 43 },
  crash: { role: "cymbal", name: "クラッシュ", short: "クラッシュ", midi: 49 },
  ride: { role: "cymbal", name: "ライド", short: "ライド", midi: 51 },
  cowbell: { role: "percussion", name: "カウベル", short: "カウベル", midi: 56 },
  shaker: { role: "percussion", name: "シェイカー", short: "シェイカー", midi: 82 },
  noise: { role: "effect", name: "ノイズ", short: "ノイズ", midi: null },
};

const fromInfo = <K extends keyof DrumInfo>(key: K) =>
  Object.fromEntries(DRUM_SOUNDS.map((sound) => [sound, DRUM_INFO[sound][key]])) as Record<DrumSound, DrumInfo[K]>;
export const DRUM_NAMES = fromInfo("name");
export const DRUM_SHORT_NAMES = fromInfo("short");

/** 役割ごとに分けた音。どちらも、画面に出す順。 */
export const DRUMS_BY_ROLE = DRUM_ROLES.map((role) => ({
  role,
  name: DRUM_ROLE_NAMES[role],
  sounds: (Object.keys(DRUM_INFO) as DrumSound[]).filter((sound) => DRUM_INFO[sound].role === role),
}));

/** 初めの行の音。行を選べなかった版の曲も、この4つで開く。 */
export const DEFAULT_DRUM_ROWS = ["kick", "snare", "hihat", "clap"] as const satisfies readonly DrumSound[];
