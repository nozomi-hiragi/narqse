import {
  BASS_SOUNDS, DRUM_KIT_NAMES, DRUM_KITS, MELODY_SOUND_NAMES, MELODY_SOUNDS, NOTE_PART_NAMES, NOTE_PARTS, type Song,
} from "../core/song";
import { firstSlot } from "../core/drumRows";
import { TURN_LABELS, type Turn } from "../touch/turn";
import type { Act } from "./App";
import { sectionStore, notePart } from "./layoutState";
import { useStore } from "./store";
import {
  fits, LAYOUT_NAMES, LAYOUTS, layoutStore, SLIDES, slideName, slideStore, turnStore, type Box,
} from "./touchState";

/** 選ぶものは、回転に付いてこない select を使わず、ボタンを並べる。 */
export function Choices<T extends string>({ label, value, options, onSelect, disabled }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onSelect(value: T): void;
  disabled?(value: T): boolean;
}) {
  return (
    <div className="touch-choices" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={id === value} disabled={disabled?.(id)} onClick={() => onSelect(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function TouchSettings({ song, act, box }: { song: Song; act: Act; box: Box }) {
  const part = notePart(useStore(sectionStore));
  const bass = part === "bass";
  const sounds = bass ? BASS_SOUNDS : MELODY_SOUNDS;
  return (
    <>
      <Choices
        label="画面に出すもの"
        value={useStore(layoutStore)}
        options={LAYOUTS.map((id) => [id, LAYOUT_NAMES[id]] as const)}
        disabled={(id) => !fits(id, box)}
        onSelect={(id) => layoutStore.set(id)}
      />
      {!LAYOUTS.every((id) => fits(id, box)) && <p className="hint">薄い字のものは、もっと大きい画面で選べます。</p>}
      <Choices
        label="弾いた音を入れる列"
        value={part}
        options={NOTE_PARTS.map((id) => [id, NOTE_PART_NAMES[id]] as const)}
        onSelect={(id) => sectionStore.set(id)}
      />
      <Choices
        label={`${NOTE_PART_NAMES[part]}の音色`}
        value={bass ? song.bassSound : song.melodySound}
        options={sounds.map((id) => [id, MELODY_SOUND_NAMES[id]] as const)}
        onSelect={(sound) => void act(bass ? "set_bass_sound" : "set_melody_sound", { sound })}
      />
      <Choices
        label="ドラムの音色"
        value={song.kits[firstSlot(song)]!}
        options={DRUM_KITS.map((id) => [id, DRUM_KIT_NAMES[id]] as const)}
        onSelect={(kit) => void act("set_drum_kit", { kit })}
      />
      <Choices
        label="押したまま、指を上下に動かすと変わるもの"
        value={useStore(slideStore)}
        options={SLIDES.map((id) => [id, slideName(id)] as const)}
        onSelect={(id) => slideStore.set(id)}
      />
      <Choices
        label="画面の向き"
        value={useStore(turnStore)}
        // ボタンには「向き: 」を繰り返さない
        options={(Object.keys(TURN_LABELS) as Turn[]).map((id) => [id, TURN_LABELS[id].replace("向き: ", "")] as const)}
        onSelect={(id) => turnStore.set(id)}
      />
    </>
  );
}
