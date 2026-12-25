import { useEffect } from "react";
import { isAudible, MIX_TRACKS, type MixTrack } from "../core/mixer";
import type { Song } from "../core/song";
import type { Act } from "./App";
import { activityStores } from "./layoutState";
import "./mixer.css";

const NAMES: Record<MixTrack, string> = { drums: "ドラム", bass: "ベース", melody: "メロディ", recording: "録音" };

const SLIDERS = [
  { key: "pan", label: "左右", min: -100, hint: "音が聞こえる位置を、左か右へ動かします。" },
  { key: "reverb", label: "響き", min: 0, hint: "広い部屋で鳴らしたような響きを足します。" },
  { key: "delay", label: "やまびこ", min: 0, hint: "少し遅れて、同じ音がくり返し返ってきます。" },
] as const;

function panText(pan: number): string {
  if (pan === 0) return "中央";
  return pan < 0 ? `左${-pan}` : `右${pan}`;
}

export function MixerPanel({ song, act }: { song: Song; act: Act }) {
  const { mixer } = song;
  // パネルを隠していても、ミュートとソロが分かるようにする
  const activity = [
    MIX_TRACKS.some((track) => mixer[track].mute) && "ミュート中",
    MIX_TRACKS.some((track) => mixer[track].solo) && "ソロ中",
  ].filter(Boolean).join("・");
  useEffect(() => {
    activityStores.mixer.set(activity);
    return () => activityStores.mixer.set("");
  }, [activity]);

  return (
    <section className="panel mixer" aria-label="ミキサー">
      {MIX_TRACKS.map((track) => (
        <div key={track} className={`mixer-row ${track}`} role="group" aria-label={`${NAMES[track]}のミキサー`}>
          <div className="mixer-name">
            <strong>{NAMES[track]}</strong>
            {!isAudible(mixer, track) && <small>いまは鳴りません</small>}
          </div>
          <div className="mixer-buttons">
            {(["mute", "solo"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={key}
                data-hint={key === "mute" ? "この音だけを消します。もう一度押すと戻ります。" : "この音だけを聞きます。もう一度押すと戻ります。"}
                aria-pressed={mixer[track][key]}
                onClick={(event) => {
                  if (event.detail !== 0) event.currentTarget.blur();
                  void act("set_mixer", { track, [key]: !mixer[track][key] });
                }}
              >
                {key === "mute" ? "ミュート" : "ソロ"}
              </button>
            ))}
          </div>
          {SLIDERS.map(({ key, label, min, hint }) => {
            const value = mixer[track][key];
            const text = key === "pan" ? panText(value) : String(value);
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
                  onChange={(event) => void act("set_mixer", { track, [key]: Number(event.target.value) })}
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
