import { useEffect, useState } from "react";
import { allPatterns } from "../core/patterns";
import { PATTERN_IDS, PATTERN_NAME_MAX, type Pattern, type Song } from "../core/song";
import type { Act } from "./App";
import { blurOnMouse as blur } from "./blur";
import { ConfirmDialog } from "./ConfirmDialog";
import "./arrange.css";

/** 「A サビ」。名前がなければ記号だけ。 */
export const patternLabel = ({ id, name }: Pick<Pattern, "id" | "name">) => (name ? `${id} ${name}` : id);

/** 選んでいるパターンに、消えて困るものが入っているか。 */
const hasContent = (song: Song) =>
  Object.keys(song.drums).length + song.chords.length + song.melody.length + song.bass.length > 0 ||
  (song.recording !== null && (song.recording.pattern ?? "A") === song.patternId);

/** パターンのタブ。選ぶ、足す、複製する、名前を付ける、消す。 */
export function PatternBar({ song, act }: { song: Song; act: Act }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => setDraft(null), [song.patternId]);
  const patterns = allPatterns(song);
  const full = patterns.length >= PATTERN_IDS.length;

  const rename = () => {
    if (draft !== null && draft.trim() !== song.patternName) void act("rename_pattern", { name: draft });
    setDraft(null);
  };

  return (
    <div className="pattern-bar" role="group" aria-label="パターン">
      <span>パターン</span>
      <div className="arrange-chips">
        {patterns.map((pattern) => (
          <span key={pattern.id} className="pattern-tab">
            <button
              type="button"
              className="arrange-chip"
              aria-pressed={pattern.id === song.patternId}
              onClick={(event) => { blur(event); void act("select_pattern", { id: pattern.id }); }}
            >
              {patternLabel(pattern)}
            </button>
            {pattern.id === song.patternId && patterns.length > 1 && (
              <button
                type="button"
                className="pattern-remove"
                aria-label={`パターン${pattern.id}を削除`}
                title={`パターン${pattern.id}を削除`}
                onClick={(event) => {
                  blur(event);
                  if (hasContent(song)) setAsking(true);
                  else void act("remove_pattern");
                }}
              >
                ×
              </button>
            )}
          </span>
        ))}
      </div>
      <button
        type="button"
        aria-label="パターンを増やす"
        title="パターンを増やす"
        data-hint="Aメロやサビのような別のパターンを作り、並べて1曲にできます。"
        disabled={full}
        onClick={(event) => { blur(event); void act("add_pattern"); }}
      >
        ＋
      </button>
      <button type="button" disabled={full} onClick={(event) => { blur(event); void act("add_pattern", { copy: true }); }}>
        複製
      </button>
      {draft === null ? (
        <button type="button" onClick={() => setDraft(song.patternName)}>名前</button>
      ) : (
        <input
          autoFocus
          aria-label={`パターン${song.patternId}の名前`}
          placeholder="サビ など"
          maxLength={PATTERN_NAME_MAX}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") rename();
            if (event.key === "Escape") setDraft(null);
          }}
        />
      )}
      {asking && (
        <ConfirmDialog
          title={`パターン${song.patternId}を削除しますか？`}
          onClose={() => setAsking(false)}
          onYes={() => void act("remove_pattern")}
        >
          入れた音も一緒に消えます。
        </ConfirmDialog>
      )}
    </div>
  );
}
