import { useSyncExternalStore, type CSSProperties } from "react";
import { DRUM_NAMES, DRUM_SHORT_NAMES, DRUM_SOUNDS, type DrumSound } from "../core/song";
import { rowSounds } from "../core/drumRows";
import { DrumKitSelect } from "./DrumKitSelect";
import { PadGroup, type PadsProps } from "./Pads";
import "./drum-pads.css";

/** 音色の組の欄と、画面の余白の幅（おおよそ）。 */
const SIDE_WIDTH = 130;
/** これより細くなるなら、段を増やす。 */
const MIN_PAD = 44;
const MAX_LINES = 3;

const onResize = (listener: () => void) => {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
};

/** 全部の名前がパッドに入らなければ、短い名前にする。字の大きさは drum-pads.css と同じ計算。 */
function padName(sound: DrumSound, width: number): string {
  const font = Math.min(20, Math.max(9, width * 0.18));
  return DRUM_NAMES[sound].length * font <= width - 6 ? DRUM_NAMES[sound] : DRUM_SHORT_NAMES[sound];
}

export function DrumPads({ song, engine, act, ...pads }: PadsProps) {
  const screen = useSyncExternalStore(onResize, () => window.innerWidth);
  const sounds = rowSounds(song);
  const count = sounds.length;
  const lines = Math.max(1, Math.min(MAX_LINES, Math.ceil((count * MIN_PAD) / (screen - SIDE_WIDTH))));
  const cols = Math.ceil(count / lines);
  const width = (screen - SIDE_WIDTH) / cols;
  const rows = sounds.map((sound) => ({ slot: DRUM_SOUNDS.indexOf(sound), name: padName(sound, width) }));
  return (
    <div className="drum-pads-frame" data-lines={lines} style={{ "--cols": cols, "--lines": lines } as CSSProperties}>
      <PadGroup {...pads} label="ドラムのパッド" pads={rows} className="drum-pads">
        <DrumKitSelect song={song} engine={engine} act={act} />
      </PadGroup>
    </div>
  );
}
