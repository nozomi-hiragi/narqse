import { firstSlot, kitSlots } from "../core/drumRows";
import { DRUM_KITS, DRUM_KIT_NAMES, KIT_SLOTS, type KitSlot, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { blurOnMouse } from "./blur";

interface Props { song: Song; engine: Engine; act: Act }

const kitOptions = DRUM_KITS.map((kit) => <option key={kit} value={kit}>{DRUM_KIT_NAMES[kit]}</option>);

/** 1番目のキットだけを選ぶ、パッド用の小さい欄。選んだら、スネアで試しに聞かせる。 */
export function DrumKitSelect({ song, engine, act }: Props) {
  const slot = firstSlot(song);
  const choose = async (kit: string) => {
    if (await act("set_drum_kit", { kit, slot })) engine.previewDrum("snare");
  };
  return (
    <label className="control">
      <span>{kitSlots(song).length > 1 ? `キット${slot}` : "音色"}</span>
      <select value={song.kits[slot]} onChange={(event) => void choose(event.target.value)}>{kitOptions}</select>
    </label>
  );
}

/** 番号を付けて登録したキット。替えると、その番号の行の音がまとめて変わる。 */
export function DrumKitSlots({ song, engine, act }: Props) {
  const slots = kitSlots(song);
  const free = KIT_SLOTS.find((slot) => !slots.includes(slot));
  const change = async (slot: KitSlot, value: string) => {
    if (value === "remove") {
      await act("remove_drum_kit", { slot });
      return;
    }
    const kit = DRUM_KITS.find((each) => each === value);
    if (kit && (await act("set_drum_kit", { kit, slot }))) engine.previewDrum("snare", kit);
  };
  return (
    <div className="kit-slots" role="group" aria-label="キット">
      <span>キット</span>
      {slots.map((slot) => (
        <label key={slot} data-hint={`${slot}番を使う行の音が、まとめて変わります。打った場所はそのままです。`}>
          <b className="kit-number">{slot}</b>
          <select aria-label={`キット${slot}`} value={song.kits[slot]} onChange={(event) => void change(slot, event.target.value)}>
            {kitOptions}
            {slots.length > 1 && <option value="remove">この番号を外す</option>}
          </select>
        </label>
      ))}
      {free !== undefined && (
        <button
          type="button"
          aria-label="キットを足す"
          data-hint="キットを足すと、行の名前の横の番号で、行ごとに選べます。"
          onClick={(event) => {
            blurOnMouse(event);
            // まだ使っていないキットを先に出す
            const kit = DRUM_KITS.find((each) => !slots.some((slot) => song.kits[slot] === each)) ?? "standard";
            void change(free, kit);
          }}
        >
          ＋
        </button>
      )}
    </div>
  );
}
