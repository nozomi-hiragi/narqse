import { isAudible, MIX_TRACKS, type MixTrack } from "../core/mixer";
import type { Song } from "../core/song";
import type { Act } from "./App";
import "./mixer.css";

const NAMES: Record<MixTrack, string> = { drums: "ドラム", melody: "メロディ", recording: "録音" };

const SLIDERS = [
  { key: "pan", label: "左右", min: -100 },
  { key: "reverb", label: "響き", min: 0 },
  { key: "delay", label: "やまびこ", min: 0 },
] as const;

function panText(pan: number): string {
  if (pan === 0) return "中央";
  return pan < 0 ? `左${-pan}` : `右${pan}`;
}

export function MixerPanel({ song, act }: { song: Song; act: Act }) {
  const { mixer } = song;
  return (
    <details className="panel mixer">
      <summary>
        <h2>ミキサー</h2>
        {/* 畳んでいても、ミュートとソロが分かるようにする */}
        {MIX_TRACKS.map((track) => (
          <span key={track}>
            {mixer[track].mute && <span className="mixer-badge mute">{NAMES[track]}：ミュート</span>}
            {mixer[track].solo && <span className="mixer-badge solo">{NAMES[track]}：ソロ</span>}
          </span>
        ))}
      </summary>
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
                aria-pressed={mixer[track][key]}
                onClick={() => void act("set_mixer", { track, [key]: !mixer[track][key] })}
              >
                {key === "mute" ? "ミュート" : "ソロ"}
              </button>
            ))}
          </div>
          {SLIDERS.map(({ key, label, min }) => {
            const value = mixer[track][key];
            const text = key === "pan" ? panText(value) : String(value);
            return (
              <label key={key} className="control">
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
    </details>
  );
}
