import { useEffect, useRef } from "react";
import { DRUM_NAMES, DRUM_SOUNDS, type DrumSound } from "../core/song";

interface Props {
  /** 音を変える行。行を足すときは "add"、閉じているときは null。 */
  target: DrumSound | "add" | null;
  rows: readonly DrumSound[];
  onPick(sound: DrumSound): void;
  onPreview(sound: DrumSound): void;
  onRemove(sound: DrumSound): void;
  onClose(): void;
}

/** ドラムの行の音を選ぶ画面。行を足すときにも使う。 */
export function DrumSoundDialog({ target, rows, onPick, onPreview, onRemove, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (target === null) dialog?.close();
    else if (!dialog?.open) dialog?.showModal();
  }, [target]);
  const adding = target === "add";

  return (
    <dialog
      ref={dialogRef}
      className="drum-sounds"
      aria-labelledby="drum-sounds-title"
      onClose={onClose}
      // 中身が全体を覆うので、dialog自身が押されるのは外側だけ
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {target !== null && (
        <div className="drum-sounds-content">
          <div className="drum-sounds-head">
            <h2 id="drum-sounds-title">{adding ? "行を足す" : `${DRUM_NAMES[target]}の行`}</h2>
            <button type="button" onClick={onClose}>閉じる</button>
          </div>
          <p>{adding ? "足す音を選びます。" : "音を選ぶと変わります。打ったマスはそのまま残ります。"}</p>
          <ul>
            {DRUM_SOUNDS.map((sound) => {
              const used = rows.includes(sound);
              const tag = !used ? "" : adding ? "使用中" : sound === target ? "今の音" : "入れ替え";
              return (
                <li key={sound}>
                  <button
                    type="button"
                    className="drum-pick"
                    disabled={adding && used}
                    aria-current={sound === target || undefined}
                    onClick={() => onPick(sound)}
                  >
                    {DRUM_NAMES[sound]}
                    {tag && <small>{tag}</small>}
                  </button>
                  <button type="button" aria-label={`${DRUM_NAMES[sound]}を試し聴き`} onClick={() => onPreview(sound)}>▶</button>
                </li>
              );
            })}
          </ul>
          {!adding && (
            <button type="button" className="drum-remove" disabled={rows.length === 1} onClick={() => onRemove(target)}>
              この行を消す
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
