import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DEFAULT_MIX } from "../core/mixer";
import { notesOverlap, NOTE_PART_NAMES, PITCHES, pitchMidi, type Note, type NotePart, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { audition, startAudition, stopAudition, updateAudition } from "../hum/audition";
import { fitNotes, suggestSettings } from "../hum/fit";
import type { Candidate, FitSettings, NoteEdit } from "../hum/model";
import type { HumResult } from "../hum/session";
import { CHORD_KEYS } from "../live/chords";
import type { Act } from "./App";
import { HumRoll } from "./HumRoll";

const GRIDS = [[4, "1拍"], [2, "半拍"], [1, "4分の1拍"]] as const;
type Listen = "solo" | "with";

/** 同時に鳴る音があるか。コードが入っている列は、消さないほうを最初の値にする。 */
const hasChord = (notes: readonly Note[]) =>
  notes.some((a, i) => notes.slice(i + 1).some((b) => a.start < b.start + b.length && b.start < a.start + a.length));

/** 聴くための仮の曲。曲そのものは変えない。 */
function temporarySong(song: Song, part: NotePart, notes: readonly Note[], listen: Listen, mode: "add" | "replace"): Song {
  if (listen === "solo") {
    // ミュートやソロで聞こえないことがないように、ミキサーは最初の状態にする
    return { ...song, drums: {}, chords: [], melody: [], bass: [], [part]: notes, recording: null, mixer: DEFAULT_MIX };
  }
  const kept = mode === "add" ? song[part].filter((old) => !notes.some((note) => notesOverlap(old, note))) : [];
  return { ...song, [part]: [...kept, ...notes] };
}

/** 音符にしたものを、聴いて、直して、曲に入れる。 */
export function HumReview({ result, song, part, engine, act, onRetry, onInserted }: {
  result: HumResult;
  song: Song;
  part: NotePart;
  engine: Engine;
  act: Act;
  onRetry(): void;
  onInserted(): void;
}) {
  const { sung, tempo, totalSteps, pattern } = result;
  const [settings, setSettings] = useState<FitSettings>(() => suggestSettings(sung, song, part));
  const [edits, setEdits] = useState<ReadonlyMap<number, NoteEdit>>(new Map());
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<"add" | "replace">(() => (hasChord(song[part]) ? "add" : "replace"));
  const [listen, setListen] = useState<Listen>("solo");
  const [message, setMessage] = useState("");
  const listening = useSyncExternalStore(audition.subscribe, audition.get) !== null;

  const candidates = useMemo(
    () => fitNotes(sung, { tempo, totalSteps }, settings, edits),
    [sung, tempo, totalSteps, settings, edits],
  );
  const notes = useMemo(() => candidates.map(({ pitch, start, length }) => ({ pitch, start, length })), [candidates]);
  const temporary = useMemo(() => temporarySong(song, part, notes, listen, mode), [song, part, notes, listen, mode]);
  // 聴いている間に直したら、すぐ音に反映する
  useEffect(() => updateAudition(temporary), [temporary]);
  useEffect(() => () => stopAudition(engine), [engine]);

  const index = candidates.findIndex((each) => each.id === selected);
  const note = candidates[index];
  // 次の音符（なければ曲の終わり）より先へは伸ばせない
  const limit = candidates[index + 1]?.start ?? totalSteps;
  const change = (patch: Partial<FitSettings>) => setSettings((old) => ({ ...old, ...patch }));
  const edit = (patch: (old: NoteEdit) => NoteEdit) => {
    if (note) setEdits((old) => new Map(old).set(note.id, patch(old.get(note.id) ?? { pitch: 0, length: 0 })));
  };
  const move = (semitones: number) => {
    edit((old) => ({ ...old, pitch: old.pitch + semitones }));
    const next = note && PITCHES[pitchMidi(note.pitch) + semitones - pitchMidi(PITCHES[0]!)];
    if (next) engine.previewNote(next, part);
  };
  const select = (candidate: Candidate) => {
    setSelected(candidate.id);
    engine.previewNote(candidate.pitch, part);
  };
  const toggle = (kind: Listen) => {
    if (listening && listen === kind) {
      stopAudition(engine);
      return;
    }
    setListen(kind);
    startAudition(engine, temporarySong(song, part, notes, kind, mode));
  };
  const insert = async () => {
    if (song.patternId !== pattern) {
      setMessage(`歌っている間のパターン${pattern}と違うため、入れませんでした。パターン${pattern}を開いてから、もう一度歌ってください。`);
      return;
    }
    stopAudition(engine);
    const rows = notes.map(({ pitch, start, length }) => [pitch, start, length]);
    if (await act("write_pattern", { [part]: rows, mode })) onInserted();
    else setMessage("曲に入れられませんでした。");
  };

  const listenButton = (kind: Listen, label: string) => (
    <button type="button" disabled={candidates.length === 0} onClick={() => toggle(kind)}>
      {listening && listen === kind ? "■ 停止" : `▶ ${label}`}
    </button>
  );
  const stepper = (label: string, value: string, buttons: readonly [string, string, () => void][]) => (
    <div className="hum-stepper" role="group" aria-label={label}>
      <span>{label} <b>{value}</b></span>
      {buttons.map(([text, name, run]) => (
        <button key={name} type="button" aria-label={name} onClick={run}>{text}</button>
      ))}
    </div>
  );
  const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

  return (
    <>
      <div className="hum-review">
        <HumRoll
          candidates={candidates}
          existing={song[part]}
          totalSteps={totalSteps}
          selected={selected}
          onSelect={select}
        />
        <div className="hum-edit" role="group" aria-label="選んだ音符を直す">
          <button type="button" disabled={!note} onClick={() => move(1)}>高く</button>
          <button type="button" disabled={!note} onClick={() => move(-1)}>低く</button>
          <button type="button" disabled={!note || note.start + note.length >= limit} onClick={() => edit((old) => ({ ...old, length: old.length + 1 }))}>長く</button>
          <button type="button" disabled={!note || note.length <= 1} onClick={() => edit((old) => ({ ...old, length: old.length - 1 }))}>短く</button>
          <button type="button" disabled={!note} onClick={() => edit((old) => ({ ...old, removed: true }))}>消す</button>
        </div>
        <div className="hum-settings">
          <p>{candidates.length > 0 ? "音符を押すと、選んで直せます。" : "音符がありません。設定を変えるか、歌い直してください。"}</p>
          {song[part].length > 0 && (
            <fieldset>
              <legend>今の{NOTE_PART_NAMES[part]}は</legend>
              <label><input type="radio" name="hum-mode" checked={mode === "add"} onChange={() => setMode("add")} />残して足す</label>
              <label><input type="radio" name="hum-mode" checked={mode === "replace"} onChange={() => setMode("replace")} />消して置き換える</label>
            </fieldset>
          )}
          <label>
            <span>リズムの細かさ</span>
            <select value={settings.grid} onChange={(event) => change({ grid: Number(event.target.value) as FitSettings["grid"] })}>
              {GRIDS.map(([grid, name]) => <option key={grid} value={grid}>{name}</option>)}
            </select>
          </label>
          <label>
            <span>キーに寄せる</span>
            <select
              value={settings.key ? `${settings.key.root}:${settings.key.minor}` : "none"}
              onChange={(event) => {
                const next = CHORD_KEYS.find(({ root, minor }) => `${root}:${minor}` === event.target.value);
                change({ key: next ? { root: next.root, minor: next.minor } : null });
              }}
            >
              <option value="none">寄せない</option>
              {[false, true].map((minor) => (
                <optgroup key={String(minor)} label={minor ? "暗い（短調）" : "明るい（長調）"}>
                  {CHORD_KEYS.filter((each) => each.minor === minor).map((each) => (
                    <option key={each.root} value={`${each.root}:${minor}`}>{each.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {stepper("高さ", signed(settings.shift), [
            ["オクターブ▼", "1オクターブ下げる", () => change({ shift: settings.shift - 12 })],
            ["▼", "半音下げる", () => change({ shift: settings.shift - 1 })],
            ["▲", "半音上げる", () => change({ shift: settings.shift + 1 })],
            ["オクターブ▲", "1オクターブ上げる", () => change({ shift: settings.shift + 12 })],
          ])}
          {stepper("位置", signed(settings.nudge), [
            ["◀前へ", "前へずらす", () => change({ nudge: settings.nudge - 1 })],
            ["後ろへ▶", "後ろへずらす", () => change({ nudge: settings.nudge + 1 })],
          ])}
        </div>
      </div>
      {message && <p className="hum-message" role="alert">{message}</p>}
      <div className="hum-foot">
        {listenButton("solo", "鼻歌だけ聴く")}
        {listenButton("with", "曲と一緒に聴く")}
        <button type="button" onClick={onRetry}>歌い直す</button>
        <button type="button" className="hum-primary" disabled={candidates.length === 0} onClick={() => void insert()}>曲に入れる</button>
      </div>
    </>
  );
}
