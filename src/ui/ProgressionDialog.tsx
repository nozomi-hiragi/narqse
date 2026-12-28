import { useEffect, useRef, useState } from "react";
import { stepSeconds } from "../audio/timing";
import { majorRootOf } from "../core/keys";
import { BEATS_PER_BAR, KEY_NAMES, STEPS_PER_BAR, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { CHORD_KEYS, chordPitches } from "../live/chords";
import { playSequence } from "../live/sequence";
import { barsForShinko, SHINKO, shinkoSlots, shinkoSteps, type Shinko } from "../presets/shinko";
import type { Act } from "./App";
import { sectionStore } from "./layoutState";

const MAJOR_KEYS = CHORD_KEYS.filter(({ minor }) => !minor);

/** 試聴の速さの倍率。1小節のコードを1拍、半小節なら半拍で鳴らす。曲に入る長さは変わらない。 */
const PREVIEW_SPEED = BEATS_PER_BAR;

/** 入れる所。 */
type Place = "chords" | "add" | "replace";
const PLACES: readonly (readonly [Place, string])[] = [
  ["chords", "コードの段"], ["add", "メロディに足す"], ["replace", "メロディと置き換える"],
];

const matches = ({ name, aliases, mood }: Shinko, words: string) =>
  [name, ...aliases, mood].some((text) => text.toLowerCase().includes(words.trim().toLowerCase()));

/** 名前のあるコード進行を、聴きながら選んで曲に入れる画面。開くたびに作り直す。 */
export function ProgressionDialog({ song, engine, act, onMessage, onClose }: {
  song: Song;
  engine: Engine;
  act: Act;
  /** 入れた結果を、元の画面に出す。 */
  onMessage(text: string): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  // 曲の頭のキー。短調は、同じ音を使う長調にする
  const songRoot = majorRootOf(song.keys[0]!);
  const [keyRoot, setKeyRoot] = useState(songRoot);
  const [words, setWords] = useState("");
  const [chosen, setChosen] = useState<Shinko | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [place, setPlace] = useState<Place>("chords");

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setNow(null);
  };
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    return () => stopRef.current?.();
  }, []);

  const listen = (progression: Shinko, root: number) => {
    stop();
    engine.stop();
    const second = stepSeconds(song.tempo) / PREVIEW_SPEED;
    stopRef.current = playSequence(
      shinkoSlots(progression, root).map(({ chord, start, length }) => ({
        pitches: chordPitches(chord), start: start * second, length: length * second,
      })),
      (pitch) => engine.noteOn(pitch, "chords"),
      setNow,
    );
  };
  const press = (progression: Shinko) => {
    if (progression === chosen && now !== null) {
      stop();
      return;
    }
    setChosen(progression);
    listen(progression, keyRoot);
  };

  const bars = chosen ? barsForShinko(chosen, song.bars) : song.bars;
  const cut = chosen !== null && shinkoSteps(chosen) > bars * STEPS_PER_BAR;
  const put = async () => {
    if (!chosen) return;
    stop();
    const to = place === "chords" ? { to: "chords" } : { to: "melody", mode: place };
    if (await act("apply_progression", { progression: chosen.id, ...(keyRoot !== songRoot && { key: KEY_NAMES[keyRoot] }), ...to })) {
      sectionStore.set(place === "chords" ? "chords" : "melody");
      onMessage(`「${chosen.name}」を入れました。${bars > song.bars ? `曲の長さは${bars}小節になりました。` : ""}`);
    }
    // 失敗の理由は後ろの画面に出るので、どちらでも閉じる
    ref.current?.close();
  };

  const shown = SHINKO.filter((each) => matches(each, words));
  return (
    <dialog
      ref={ref}
      className="presets progressions"
      aria-labelledby="progressions-title"
      onClose={onClose}
    >
      <div className="presets-head">
        <h2 id="progressions-title">コード進行を選ぶ</h2>
        <button type="button" onClick={() => ref.current?.close()}>閉じる</button>
      </div>
      <div className="progressions-tools">
        <label className="control">
          <span>キー</span>
          <select
            value={keyRoot}
            onChange={(event) => {
              const root = Number(event.target.value);
              setKeyRoot(root);
              if (chosen && now !== null) listen(chosen, root);
            }}
          >
            {MAJOR_KEYS.map(({ root, name }) => <option key={root} value={root}>{name}</option>)}
          </select>
        </label>
        <input
          type="search"
          value={words}
          placeholder="名前や雰囲気で探す"
          aria-label="名前や雰囲気で探す"
          onChange={(event) => setWords(event.target.value)}
        />
      </div>
      <div className="presets-body">
        <ul className="progressions-list">
          {shown.map((each) => (
            <li key={each.id}>
              <button type="button" aria-pressed={each === chosen} onClick={() => press(each)}>
                {each === chosen && now !== null ? "■" : "▶"} {each.name}
                <span className="progressions-chords">
                  {shinkoSlots(each, keyRoot).map(({ name }, index) => (
                    <span key={index} data-now={each === chosen && index === now}>{name}</span>
                  ))}
                </span>
                <small>{each.mood}</small>
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p>見つかりません。</p>}
      </div>
      <div className="presets-foot">
        <fieldset className="presets-mode">
          <legend>入れる所</legend>
          {PLACES.map(([id, label]) => (
            <label key={id}>
              <input type="radio" name="progressions-place" checked={place === id} onChange={() => setPlace(id)} />
              {label}
            </label>
          ))}
        </fieldset>
        <button type="button" disabled={!chosen} onClick={() => void put()}>曲に入れる</button>
        <span role="status">
          {!chosen && "押すと鳴ります。"}
          {chosen && cut && `長い進行なので、最初の${bars}小節だけ入ります。`}
          {chosen && place === "chords" && keyRoot !== songRoot && "曲の頭のキーも変わります。"}
          {chosen && !cut && bars > song.bars && `曲の長さは${bars}小節に伸びます。`}
        </span>
      </div>
    </dialog>
  );
}
