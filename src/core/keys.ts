// 曲のキーと転調。キーは入れた所から、次に入れた所の手前まで続く。
import { KEY_NAMES, pitchMidi, type Pitch, type Scale, type SongKey } from "./song";

const SCALE_STEPS: Record<Scale, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

/** 主音。C=0〜B=11。 */
export const tonicOf = ({ key }: Pick<SongKey, "key">): number => KEY_NAMES.indexOf(key);

/** 同じ音を使う長調の主音。コードの番号はここから数える。 */
export const majorRootOf = (key: Pick<SongKey, "key" | "scale">): number =>
  (tonicOf(key) + (key.scale === "minor" ? 3 : 0)) % 12;

/** そのステップのキー。 */
export const keyAt = (keys: readonly SongKey[], step: number): SongKey => keys.findLast(({ start }) => start <= step) ?? keys[0]!;

/** キーの中での音の役目。root は主音、in はスケールの音、out は外れた音。 */
export type ScaleRole = "root" | "in" | "out";
export function scaleRole(pitch: Pitch, key: SongKey): ScaleRole {
  const step = (pitchMidi(pitch) - tonicOf(key) + 12) % 12;
  if (step === 0) return "root";
  return SCALE_STEPS[key.scale].includes(step) ? "in" : "out";
}

/** その場所にキーを入れる。もうあれば替える。 */
export function putKey(keys: readonly SongKey[], added: SongKey): SongKey[] {
  return [...keys.filter(({ start }) => start !== added.start), added].sort((a, b) => a.start - b.start);
}

/**
 * start のキーを to へ動かす。to に別のキーがあれば、2つを入れ替える。
 * 曲の頭には必ずキーがいるので、頭のキーを空いた所へ動かしたときは、頭にも残す。
 */
export function moveKey(keys: readonly SongKey[], start: number, to: number): SongKey[] {
  const held = keys.find((each) => each.start === start);
  if (!held || start === to) return [...keys];
  const target = keys.find((each) => each.start === to);
  const rest = keys.filter((each) => each !== held && each !== target);
  if (target) rest.push({ ...target, start });
  else if (start === 0) rest.push(held);
  return [...rest, { ...held, start: to }].sort((a, b) => a.start - b.start);
}

/** 主音だけを、長調で数えて root に合わせる。長調か短調かは変えない。 */
export function withMajorRoot(key: SongKey, root: number): SongKey {
  return { ...key, key: KEY_NAMES[(root + (key.scale === "minor" ? 9 : 0)) % 12]! };
}
