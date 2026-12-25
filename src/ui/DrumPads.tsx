import { DRUM_NAMES, DRUM_SOUNDS } from "../core/song";
import { DrumKitSelect } from "./DrumKitSelect";
import { PadGroup, type PadsProps } from "./Pads";
import "./drum-pads.css";

const PADS = DRUM_SOUNDS.map((sound, slot) => ({ slot, name: DRUM_NAMES[sound] }));

export function DrumPads({ song, engine, act, ...pads }: PadsProps) {
  return (
    <PadGroup {...pads} label="ドラムのパッド" pads={PADS} className="drum-pads">
      <DrumKitSelect song={song} engine={engine} act={act} />
    </PadGroup>
  );
}
