import { useEffect, type MouseEvent } from "react";
import { EFFECT_PRESETS, EFFECT_PRESET_IDS, SPACES, SPACE_NAMES, effectPresetOf } from "../core/effects";
import { MIX_TRACKS, type MixTrack } from "../core/mixer";
import type { Song } from "../core/song";
import type { Act } from "./App";
import { activityStores } from "./layoutState";
import "./effects.css";

const NAMES: Record<MixTrack, string> = { drums: "ドラム", bass: "ベース", melody: "メロディ", recording: "録音" };

const SLIDERS = [
  { key: "tone", label: "明るさ", min: -100, hint: "左でこもった音、右ではっきりした音になります。" },
  { key: "low", label: "低音", min: -100, hint: "低い音の量です。左で軽く、右でどっしりします。" },
  { key: "drive", label: "迫力", min: 0, hint: "太く、少しざらついた音にします。" },
  { key: "width", label: "広がり", min: 0, hint: "音を左右に広げます。イヤホンで聞くとよく分かります。" },
] as const;

/** min が負のつまみは、どちらに動かしたかが分かるように符号を付ける。 */
function valueText(value: number, min: number): string {
  if (value === 0) return "そのまま";
  return min < 0 && value > 0 ? `+${value}` : String(value);
}

/** 音の感じを変えるつまみ。どこに置いても動くように、曲と命令だけを受け取る。 */
export function EffectsPanel({ song, act }: { song: Song; act: Act }) {
  const { effects, mixer } = song;
  const preset = effectPresetOf(effects);
  const silentSpace = MIX_TRACKS.every((track) => mixer[track].reverb === 0);
  // パネルを隠していても、加工していることが分かるようにする
  const activity = preset === "plain" ? "" : preset === null ? "調整中" : EFFECT_PRESETS[preset].name;
  useEffect(() => {
    activityStores.effects.set(activity);
    return () => activityStores.effects.set("");
  }, [activity]);

  const choose = (id: (typeof EFFECT_PRESET_IDS)[number]) => (event: MouseEvent<HTMLButtonElement>) => {
    // マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない
    if (event.detail !== 0) event.currentTarget.blur();
    void act("apply_effect_preset", { preset: id });
  };

  return (
    <section className="panel effects" aria-label="音の加工">
      <div className="effects-top">
        <div className="effects-presets" role="group" aria-label="おまかせ">
          <strong>おまかせ</strong>
          {EFFECT_PRESET_IDS.map((id) => (
            <button
              key={id}
              type="button"
              data-hint={`${EFFECT_PRESETS[id].detail}。`}
              aria-pressed={preset === id}
              onClick={choose(id)}
            >
              {EFFECT_PRESETS[id].name}
            </button>
          ))}
        </div>
        <label className="control" data-hint="ミキサーの「響き」を上げたときに、どんな場所で鳴っているように聞こえるかを選びます。">
          <span>響きの場所</span>
          <select value={effects.space} onChange={(event) => void act("set_space", { space: event.target.value })}>
            {SPACES.map((space) => (
              <option key={space} value={space}>{SPACE_NAMES[space]}</option>
            ))}
          </select>
          {silentSpace && <small>ミキサーの「響き」を上げると聞こえます</small>}
        </label>
      </div>
      {MIX_TRACKS.map((track) => (
        <div key={track} className={`effects-row ${track}`} role="group" aria-label={`${NAMES[track]}の音の加工`}>
          <strong className="effects-name">{NAMES[track]}</strong>
          {SLIDERS.map(({ key, label, min, hint }) => {
            const value = effects[track][key];
            const text = valueText(value, min);
            return (
              <label key={key} className="control" data-hint={hint}>
                <span>{label}</span>
                <input
                  type="range"
                  min={min}
                  max={100}
                  value={value}
                  aria-label={`${NAMES[track]}の${label}`}
                  aria-valuetext={text}
                  onChange={(event) => void act("set_effects", { track, [key]: Number(event.target.value) })}
                />
                <span className="value">{text}</span>
              </label>
            );
          })}
        </div>
      ))}
    </section>
  );
}
