import { firstSlot, kitSlots } from "../core/drumRows";
import { DRUM_KITS, DRUM_KIT_NAMES, KIT_SLOTS, type DrumKit, type KitSlot, type Song } from "../core/song";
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
      <span>{kitSlots(song).length > 1 ? `スロット${slot}` : "音色"}</span>
      <select value={song.kits[slot]} onChange={(event) => void choose(event.target.value)}>{kitOptions}</select>
    </label>
  );
}

/** 番号を付けたスロットに入れたキット。替えると、その番号の行の音がまとめて変わる。 */
export function DrumKitSlots({ song, engine, act }: Props) {
  const slots = kitSlots(song);
  const free = KIT_SLOTS.find((slot) => !slots.includes(slot));
  const last = slots.at(-1)!;
  const change = async (slot: KitSlot, kit: DrumKit) => {
    if (await act("set_drum_kit", { kit, slot })) engine.previewDrum("snare", kit);
  };
  return (
    <div className="kit-slots" role="group" aria-label="キットのスロット">
      <span>スロット</span>
      {slots.map((slot) => (
        <label key={slot} data-hint={`${slot}番を使う行の音が、まとめて変わります。打った場所はそのままです。`}>
          <b className="kit-number">{slot}</b>
          <select aria-label={`スロット${slot}のキット`} value={song.kits[slot]} onChange={(event) => void change(slot, event.target.value as DrumKit)}>
            {kitOptions}
          </select>
        </label>
      ))}
      {slots.length > 1 && (
        <button
          type="button"
          className="kit-remove"
          aria-label={`スロット${last}を削除`}
          title={`スロット${last}を削除`}
          data-hint={`スロット${last}を外します。使っていた行は${slots[0]}番に移ります。`}
          onClick={(event) => {
            blurOnMouse(event);
            void act("remove_drum_kit", { slot: last });
          }}
        >
          ×
        </button>
      )}
      {free !== undefined && (
        <button
          type="button"
          aria-label="スロットを増やす"
          title="スロットを増やす"
          data-hint="スロットを増やすと、行の名前の左の番号で、行ごとにキットを選べます。"
          onClick={(event) => {
            blurOnMouse(event);
            // まだ使っていないキットを先に出す
            void change(free, DRUM_KITS.find((each) => !slots.some((slot) => song.kits[slot] === each)) ?? "standard");
          }}
        >
          ＋
        </button>
      )}
    </div>
  );
}
