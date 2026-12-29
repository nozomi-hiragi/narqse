import { useState, type RefObject } from "react";
import { keyAt, moveKey } from "../core/keys";
import { KEY_NAMES, SCALE_NAMES, SCALES, type Scale, type SongKey } from "../core/song";
import { keyLabel } from "../live/chords";
import type { Act } from "./App";
import { blurOnMouse } from "./blur";
import { SmallDialog } from "./ConfirmDialog";
import { cellClass, columns, rovingCell, useRovingGrid } from "./grid";
import { barName, inBar, usePhase } from "./phase";
import { useChordDrag } from "./useChordDrag";

const labelOf = ({ key, scale }: Pick<SongKey, "key" | "scale">) => keyLabel(KEY_NAMES.indexOf(key), scale === "minor");

/** 「2小節目の5マス目」。小節の頭なら、小節だけ。 */
function placeName(step: number, phase: number): string {
  const at = inBar(step, phase);
  return `${barName(step, phase)}${at ? `の${at + 1}マス目` : ""}`;
}

/** キーの行。押したマスにキーが入り、次に入れた所まで続く。 */
export function KeyRow({ keys, steps, act, open, scrollRef }: {
  keys: readonly SongKey[];
  steps: number;
  act: Act;
  open: boolean;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const { moving, dragProps } = useChordDrag(scrollRef, open, steps, ({ start, to }) => act("move_key", { start, to }), {
    cells: ".key-cells", chip: ".key-mark",
  });
  const phase = usePhase();
  // 動かしている間は、離したときの形を見せる
  const shown = moving ? moveKey(keys, moving.start, moving.to) : keys;
  const { cursorCol, onCursor, gridProps } = useRovingGrid(1, steps);
  /** 選ぶ画面を出しているキーの、始まりのステップ。 */
  const [editing, setEditing] = useState<number | null>(null);
  const edited = keys.find(({ start }) => start === editing);

  const press = async (step: number) => {
    // まだなければ、今のキーのまま入れてから選ぶ
    if (!keys.some(({ start }) => start === step)) {
      const { key, scale } = keyAt(keys, step);
      if (!(await act("set_key", { key, scale, start: step }))) return;
    }
    setEditing(step);
  };

  return (
    <>
      <div className="row key-row">
        <div className="label"><span>キー</span></div>
        <div className="cells key-cells" style={columns(steps)} role="group" aria-label="キー" {...gridProps} {...dragProps}>
          {Array.from({ length: steps }, (_, step) => {
            const key = shown.find(({ start }) => start === step);
            return (
              <button
                key={step}
                type="button"
                className={key ? `${cellClass(step, phase)} key-mark` : cellClass(step, phase)}
                data-start={key ? step : undefined}
                data-lift={moving?.to === step || undefined}
                aria-haspopup="dialog"
                aria-label={key ? `${placeName(step, phase)}から ${labelOf(key)} ${SCALE_NAMES[key.scale]}、押すと変える` : `${placeName(step, phase)}でキーを変える`}
                data-hint={key ? "ここからのキーです。押すと変えられ、ドラッグで動かせます。" : "押すと、ここからのキーを変えられます（転調）。コードも一緒に変わります。"}
                onClick={(event) => { blurOnMouse(event); void press(step); }}
                {...rovingCell(0, step, cursorCol(0), onCursor)}
              >
                {key && labelOf(key)}
              </button>
            );
          })}
        </div>
      </div>
      {edited && (
        <SmallDialog title={`${placeName(edited.start, phase)}からのキー`} onClose={() => setEditing(null)}>
          {(close) => (
            <>
              <p>
                <select
                  aria-label="キー"
                  value={edited.key}
                  onChange={(event) => void act("set_key", { ...edited, key: event.target.value })}
                >
                  {KEY_NAMES.map((name, root) => (
                    <option key={name} value={name}>{keyLabel(root, edited.scale === "minor").replace(/m$/, "")}</option>
                  ))}
                </select>
                <select
                  aria-label="スケール"
                  value={edited.scale}
                  onChange={(event) => void act("set_key", { ...edited, scale: event.target.value as Scale })}
                >
                  {SCALES.map((scale) => <option key={scale} value={scale}>{SCALE_NAMES[scale]}</option>)}
                </select>
              </p>
              <button type="button" onClick={(event) => { blurOnMouse(event); close(); }}>閉じる</button>
              {edited.start > 0 && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    close();
                    void act("remove_key", { start: edited.start });
                  }}
                >
                  ここのキーを削除
                </button>
              )}
            </>
          )}
        </SmallDialog>
      )}
    </>
  );
}
