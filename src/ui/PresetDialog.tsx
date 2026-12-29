import { useRef, useState } from "react";
import type { Song } from "../core/song";
import { BASS_STYLES, BASS_STYLE_IDS } from "../presets/bass";
import { PROGRESSIONS, PROGRESSION_IDS, type ProgressionId } from "../presets/chords";
import { DRUM_PATTERNS, DRUM_PATTERN_IDS } from "../presets/drums";
import type { Engine } from "../core/types";
import { SHINKO } from "../presets/shinko";
import { lengthName } from "./phase";
import type { Act } from "./App";
import { ProgressionDialog } from "./ProgressionDialog";
import { useUiAction } from "./uiActions";
import "./presets.css";

interface Props {
  song: Song;
  engine: Engine;
  playing: boolean;
  canUndo: boolean;
  act: Act;
}

/** 「お手本から選ぶ」の画面。入れた結果は、画面を開いたまま聴いたり戻したりできる。 */
export function PresetDialog({ song, engine, playing, canUndo, act }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [message, setMessage] = useState("");
  // ベースは、最後に入れたコード進行に合わせるのがふつう
  const [progression, setProgression] = useState<ProgressionId>("bright");

  const apply = async (name: string, input: unknown, done: string) => {
    const ok = await act(name, input);
    if (ok) setMessage(done);
    return ok;
  };

  const [choosing, setChoosing] = useState(false);

  useUiAction("presets", () => {
    setMessage("");
    dialogRef.current?.showModal();
  });

  return (
    <dialog ref={dialogRef} className="presets" aria-labelledby="presets-title">
      <div className="presets-head">
        <h2 id="presets-title">お手本から選ぶ</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      <div className="presets-body">
        <p>押すと、今の曲の長さ（{lengthName(song)}）ぶん入ります。</p>

        <h3>ドラムのリズム</h3>
        <p>今のドラムは置き換わります。</p>
        <div className="presets-list">
          {DRUM_PATTERN_IDS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() =>
                void apply("apply_drum_pattern", { pattern: id }, `ドラムに「${DRUM_PATTERNS[id].name}」を入れました。`)
              }
            >
              {DRUM_PATTERNS[id].name}
              <small>{DRUM_PATTERNS[id].detail}</small>
            </button>
          ))}
        </div>

        <h3>伴奏のコード進行</h3>
        <p>和音がメロディのマス目に入ります。</p>
        <fieldset className="presets-mode">
          <legend>今のメロディは</legend>
          <label>
            <input type="radio" name="presets-mode" checked={mode === "add"} onChange={() => setMode("add")} />
            残して足す
          </label>
          <label>
            <input type="radio" name="presets-mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
            消して置き換える
          </label>
        </fieldset>
        <div className="presets-list">
          {PROGRESSION_IDS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={async () => {
                const done = `「${PROGRESSIONS[id].name}」のコードを入れました。`;
                if (await apply("apply_chords", { progression: id, mode }, done)) setProgression(id);
              }}
            >
              {PROGRESSIONS[id].name}
              <small>{PROGRESSIONS[id].chords.join(" → ")}</small>
            </button>
          ))}
        </div>
        <p>名前のある進行は、コードの段にも入れられます。</p>
        <button type="button" className="presets-more" onClick={() => setChoosing(true)}>
          名前のある進行から選ぶ（{SHINKO.length}種類）
        </button>

        <h3>ベース</h3>
        <p>今のベースは置き換わります。</p>
        <label className="control presets-progression">
          <span>コード進行</span>
          <select value={progression} onChange={(event) => setProgression(event.target.value as ProgressionId)}>
            {PROGRESSION_IDS.map((id) => (
              <option key={id} value={id}>{PROGRESSIONS[id].name}</option>
            ))}
          </select>
        </label>
        <div className="presets-list">
          {BASS_STYLE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() =>
                void apply("apply_bass", { progression, style: id }, `ベースに「${BASS_STYLES[id].name}」を入れました。`)
              }
            >
              {BASS_STYLES[id].name}
              <small>{BASS_STYLES[id].detail}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="presets-foot">
        <button type="button" onClick={() => void act(playing ? "stop" : "play")}>
          {playing ? "■ 停止" : "▶ 再生して聴く"}
        </button>
        <button type="button" disabled={!canUndo} onClick={() => void apply("undo", {}, "元に戻しました。")}>
          ↶ 元に戻す
        </button>
        <span role="status">{message}</span>
      </div>
      {choosing && (
        <ProgressionDialog song={song} engine={engine} act={act} onMessage={setMessage} onClose={() => setChoosing(false)} />
      )}
    </dialog>
  );
}
