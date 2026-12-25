import type { Pitch } from "../core/song";
import type { Player } from "./player";

/*
 * 和音をまとめて弾く。鳴るのは、最後に押した1つだけ。
 * 音ごとに別のsourceで player に渡すので、記録は鍵盤と同じように働く。
 */

const prefix = (source: string) => `chord:${source}#`;

/** onChange には、押している番号（離したらnull）が届く。 */
export function createChordPlayer(
  player: Pick<Player, "press" | "releasePrefix">,
  onChange: (slot: number | null) => void,
) {
  let current: { source: string; slot: number } | null = null;

  const stop = () => {
    if (!current) return;
    player.releasePrefix(prefix(current.source));
    current = null;
  };
  const releaseAll = () => {
    if (!current) return;
    stop();
    onChange(null);
  };

  return {
    press(source: string, slot: number, pitches: readonly Pitch[]): void {
      // 前の和音と同じ音も鳴り直すように、先に切る
      stop();
      pitches.forEach((pitch, index) => player.press(`${prefix(source)}${index}`, pitch));
      current = { source, slot };
      onChange(slot);
    },
    /** 前の和音を押していた指やキーを離しても、今の和音は止めない。 */
    release(source: string): void {
      if (current?.source === source) releaseAll();
    },
    releasePrefix(start: string): void {
      if (current?.source.startsWith(start)) releaseAll();
    },
    releaseAll,
  };
}
