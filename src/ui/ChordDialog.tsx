import { useEffect, useRef, useState } from "react";
import { isBlackKey, PITCHES, pitchName, solfege, type Pitch } from "../core/song";
import type { Engine } from "../core/types";
import {
  CHORD_NAME_MAX, CHORD_TYPE_NAMES, CHORD_TYPES, chordName, chordPitches, FREE_CHORD_MAX, keyChords,
  type Chord, type ChordType, type TypedChord,
} from "../live/chords";
import { blackStyle } from "./blackKey";
import { editorStore, notePart } from "./layoutState";
import { chordStore, useChords } from "./useChords";
import "./presets.css";

const ROOTS = [
  "C（ド）", "C#（ド#）", "D（レ）", "E♭（ミ♭）", "E（ミ）", "F（ファ）",
  "F#（ファ#）", "G（ソ）", "A♭（ラ♭）", "A（ラ）", "B♭（シ♭）", "B（シ）",
];
const INVERSIONS = ["基本の形", "1つ目の転回（一番低い音を上へ）", "2つ目の転回（低い2つの音を上へ）"];
const OCTAVES = [[2, "低い"], [3, "ふつう"], [4, "高い"], [5, "とても高い"]] as const;
/** 鍵盤で選べる範囲。 */
const KEYS = PITCHES.slice(PITCHES.indexOf("C2"), PITCHES.indexOf("C6") + 1);
const WHITE_COUNT = KEYS.filter((pitch) => !isBlackKey(pitch)).length;
const LISTEN_MS = 600;

interface Draft {
  mode: "typed" | "free";
  typed: TypedChord;
  /** 鍵盤で選んだ音。種類から選び直すと、その音に置き換わる。 */
  pitches: readonly Pitch[];
  name: string;
}

const typedDraft = (typed: TypedChord): Draft => ({ mode: "typed", typed, pitches: chordPitches(typed), name: "" });
const C_MAJOR = typedDraft({ root: 0, type: "major", inversion: 0, octave: 3 });

/** 場所を選んだときに出す内容。空きなら、今の作りかけを引き継ぐ。 */
function draftFor(chord: Chord | null | undefined, current: Draft): Draft {
  if (!chord) return { ...current, name: "" };
  const name = chord.name ?? "";
  if ("pitches" in chord) return { ...current, mode: "free", pitches: chord.pitches, name };
  return { ...typedDraft(chord), name };
}

function chordOf({ mode, typed, pitches, name }: Draft): Chord {
  const own = name.trim() || undefined;
  return mode === "typed" ? { ...typed, name: own } : { pitches, name: own };
}

/** 「コードを登録」の画面。開くたびに作り直す。 */
export function ChordDialog({ engine, initialSlot, onClose }: { engine: Engine; initialSlot?: number; onClose(): void }) {
  const book = useChords();
  const [slot, setSlot] = useState(() => initialSlot ?? Math.max(0, chordStore.get().mine.indexOf(null)));
  const [draft, setDraft] = useState(() => draftFor(chordStore.get().mine[slot], C_MAJOR));
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keysRef = useRef<HTMLDivElement>(null);
  const sounding = useRef<{ offs: (() => void)[]; timer?: ReturnType<typeof setTimeout> }>({ offs: [] });

  const stop = () => {
    clearTimeout(sounding.current.timer);
    for (const off of sounding.current.offs.splice(0)) off();
  };
  // previewNote は再生中に鳴らないので、noteOn で鳴らして自分で止める
  const listen = (pitches: readonly Pitch[]) => {
    stop();
    const part = notePart(editorStore.get());
    sounding.current.offs = pitches.map((pitch) => engine.noteOn(pitch, part));
    sounding.current.timer = setTimeout(stop, LISTEN_MS);
  };

  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
    return stop;
  }, []);

  // 鍵盤を出したときは、選んでいる音（なければC3）が見える位置にする
  useEffect(() => {
    if (draft.mode !== "free") return;
    const scroll = keysRef.current;
    const key = scroll?.querySelector<HTMLElement>(`[data-pitch="${chordPitches({ pitches: draft.pitches })[0] ?? "C3"}"]`);
    if (scroll && key) scroll.scrollLeft = key.offsetLeft - key.offsetWidth;
  }, [draft.mode, slot]);

  const chord = chordOf(draft);
  const pitches = chordPitches(chord);
  const autoName = chordName({ ...chord, name: undefined }, book.key);
  const saved = book.mine[slot] ?? null;

  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setMessage("");
  };
  const changeTyped = (next: Partial<TypedChord>) => {
    const typed = { ...draft.typed, ...next };
    change({ typed, pitches: chordPitches(typed) });
  };
  const select = (index: number) => {
    const chosen = book.mine[index];
    setSlot(index);
    setDraft(draftFor(chosen, draft));
    setMessage("");
    if (chosen) listen(chordPitches(chosen));
    else stop();
  };
  const toggle = (pitch: Pitch) => {
    const on = draft.pitches.includes(pitch);
    if (!on && draft.pitches.length >= FREE_CHORD_MAX) {
      setMessage(`音は${FREE_CHORD_MAX}個までです。`);
      return;
    }
    change({ pitches: chordPitches({ pitches: on ? draft.pitches.filter((each) => each !== pitch) : [...draft.pitches, pitch] }) });
    if (!on) listen([pitch]);
  };
  const write = (next: Chord | null) => {
    const current = chordStore.get();
    chordStore.set({ ...current, mine: current.mine.map((each, index) => (index === slot ? next : each)) });
  };
  const register = () => {
    write(chord);
    const done = `「${chordName(chord, book.key)}」を${slot + 1}番に登録しました。`;
    const mine = chordStore.get().mine;
    const next = mine.map((_, step) => (slot + 1 + step) % mine.length).find((index) => !mine[index]);
    if (next !== undefined) {
      setSlot(next);
      setDraft({ ...draft, name: "" });
    }
    setMessage(done);
  };

  return (
    <dialog
      ref={dialogRef}
      className="presets chord-dialog"
      aria-labelledby="chord-dialog-title"
      onClose={() => {
        stop();
        onClose();
      }}
    >
      <div className="presets-head">
        <h2 id="chord-dialog-title">コードを登録</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      <div className="presets-body">
        <div className="chord-slots" role="group" aria-label="自分のコードの場所">
          {book.mine.map((each, index) => (
            <button key={index} type="button" aria-pressed={index === slot} data-empty={!each} onClick={() => select(index)}>
              <small>{index + 1}番</small>
              {each ? chordName(each, book.key) : "空き"}
            </button>
          ))}
        </div>
        <p className="chord-note">曲のキーを変えても、ここに登録したコードは変わりません。</p>

        <fieldset className="presets-mode">
          <legend>作り方</legend>
          <label>
            <input type="radio" name="chord-mode" checked={draft.mode === "typed"} onChange={() => change({ mode: "typed" })} />
            種類から選ぶ
          </label>
          <label>
            <input type="radio" name="chord-mode" checked={draft.mode === "free"} onChange={() => change({ mode: "free" })} />
            鍵盤で選ぶ
          </label>
        </fieldset>

        {draft.mode === "typed" ? (
          <div className="chord-fields">
            <label>
              ルート（土台の音）
              <select value={draft.typed.root} onChange={(event) => changeTyped({ root: Number(event.target.value) })}>
                {ROOTS.map((name, root) => <option key={name} value={root}>{name}</option>)}
              </select>
            </label>
            <label>
              種類
              <select value={draft.typed.type} onChange={(event) => changeTyped({ type: event.target.value as ChordType })}>
                {CHORD_TYPES.map((type) => <option key={type} value={type}>{CHORD_TYPE_NAMES[type]}</option>)}
              </select>
            </label>
            <label>
              音の重ね方（転回）
              <select value={draft.typed.inversion} onChange={(event) => changeTyped({ inversion: Number(event.target.value) })}>
                {INVERSIONS.map((name, inversion) => <option key={name} value={inversion}>{name}</option>)}
              </select>
            </label>
            <label>
              高さ
              <select value={draft.typed.octave} onChange={(event) => changeTyped({ octave: Number(event.target.value) })}>
                {OCTAVES.map(([octave, name]) => <option key={octave} value={octave}>{name}</option>)}
              </select>
            </label>
          </div>
        ) : (
          <>
            <p>鍵を押すと、音が入ったり外れたりします（{FREE_CHORD_MAX}個まで）。</p>
            <div className="chord-keys-scroll" ref={keysRef}>
              <div className="chord-keys" role="group" aria-label="鍵盤" style={{ width: `${WHITE_COUNT * 30}px` }}>
                {KEYS.map((pitch) => {
                  const black = isBlackKey(pitch);
                  return (
                    <button
                      key={pitch}
                      type="button"
                      className={black ? "chord-key black" : "chord-key"}
                      style={black ? blackStyle(pitch, KEYS) : undefined}
                      data-pitch={pitch}
                      aria-pressed={draft.pitches.includes(pitch)}
                      aria-label={pitchName(pitch)}
                      onClick={() => toggle(pitch)}
                    >
                      {!black && <span aria-hidden="true">{solfege(pitch)}{pitch.startsWith("C") && <small>{pitch}</small>}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <p className="chord-result" role="status">
          <b>{autoName || "音を選んでください"}</b> {pitches.map(solfege).join("・")}
        </p>

        <h3>キーに合うコードから写す</h3>
        <div className="chord-copy">
          {keyChords(book.key).map((each, degree) => (
            <button key={degree} type="button" onClick={() => {
              change({ typed: each, pitches: chordPitches(each), name: "" });
              listen(chordPitches(each));
            }}>
              {chordName(each, book.key)}
            </button>
          ))}
        </div>

        <label className="chord-name">
          名前
          <input
            type="text"
            maxLength={CHORD_NAME_MAX}
            value={draft.name}
            placeholder={autoName}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
      </div>
      <div className="presets-foot">
        <button type="button" disabled={pitches.length === 0} onClick={() => listen(pitches)}>♪ 聴く</button>
        <button type="button" className="chord-register" disabled={pitches.length === 0} onClick={register}>
          {slot + 1}番に登録する
        </button>
        <button type="button" disabled={!saved} onClick={() => {
          write(null);
          stop();
          setMessage(`${slot + 1}番を消しました。「登録する」で戻せます。`);
        }}>
          消す
        </button>
        <span role="status">{message}</span>
      </div>
    </dialog>
  );
}
