import { useEffect, useRef, useState, type MouseEvent } from "react";
import { solfege } from "../core/song";
import { BASS_SLOT, MORE_SLOT, pickedChord } from "../live/chordPicker";
import { chordName, chordPitches } from "../live/chords";
import { chordStore, chordViewStore, pickStore, useChords, useChordView, usePick, type ChordView } from "./useChords";
import "./presets.css";
import "./chords.css";

const VIEWS: readonly (readonly [ChordView, string])[] = [["fit", "曲に合うコード"], ["all", "コードを選ぶ"]];

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
const blur = (event: MouseEvent<HTMLButtonElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

export function ChordViewSwitch() {
  const view = useChordView();
  return (
    <span className="chord-view" role="group" aria-label="コードの出し方">
      {VIEWS.map(([value, name]) => (
        <button key={value} type="button" aria-pressed={view === value} onClick={(event) => {
          blur(event);
          pickStore.set({ ...pickStore.get(), choosingBass: false });
          chordViewStore.set(value);
        }}>
          {name}
        </button>
      ))}
    </span>
  );
}

/** 今のコードの名前と音。低い音を選んでいる間は、その案内。 */
export function PickedName() {
  const pick = usePick();
  const { key } = useChords();
  const chord = pickedChord(pick);
  return (
    <span className="chord-picked" role="status">
      {pick.choosingBass ? (
        <b>低い音を押してください</b>
      ) : (
        <>
          <b>{chordName(chord, key)}</b> {chordPitches(chord).map(solfege).join("・")}
        </>
      )}
    </span>
  );
}

export function PickerButtons({ onSave, keysOf }: {
  onSave(): void;
  /** 切り替えのキーの名前。タッチの画面では渡さない。 */
  keysOf?(slot: number): string[];
}) {
  const pick = usePick();
  const hint = (slot: number) => {
    const keys = keysOf?.(slot);
    return keys?.length ? <kbd>{keys.join(" ")}</kbd> : null;
  };
  return (
    <>
      <button type="button" className="chord-bass" aria-pressed={pick.choosingBass} onClick={(event) => {
        blur(event);
        pickStore.set({ ...pickStore.get(), choosingBass: !pick.choosingBass });
      }}>
        低い音を変える{hint(BASS_SLOT)}
      </button>
      <button type="button" onClick={(event) => {
        blur(event);
        pickStore.set({ ...pickStore.get(), more: !pick.more });
      }}>
        {pick.more ? "よく使う種類" : "もっと見る"}{hint(MORE_SLOT)}
      </button>
      <button type="button" onClick={(event) => {
        blur(event);
        onSave();
      }}>
        よく使う場所に置く
      </button>
    </>
  );
}

/** 今のコードを、自分のコードの場所に置く画面。開くたびに作り直す。 */
export function SavePickDialog({ onClose }: { onClose(): void }) {
  const book = useChords();
  const [chord] = useState(() => pickedChord(pickStore.get()));
  // 1回押した、使っている場所
  const [confirm, setConfirm] = useState<number | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  const put = (slot: number) => {
    if (book.mine[slot] && confirm !== slot) {
      setConfirm(slot);
      return;
    }
    const current = chordStore.get();
    chordStore.set({ ...current, mine: current.mine.map((each, index) => (index === slot ? chord : each)) });
    ref.current?.close();
  };

  return (
    <dialog ref={ref} className="presets chord-dialog" aria-labelledby="chord-save-title" onClose={onClose}>
      <div className="presets-head">
        <h2 id="chord-save-title">「{chordName(chord, book.key)}」を置く場所</h2>
        <button type="button" onClick={() => ref.current?.close()}>閉じる</button>
      </div>
      <div className="presets-body">
        <div className="chord-slots" role="group" aria-label="自分のコードの場所">
          {book.mine.map((each, index) => (
            <button key={index} type="button" aria-pressed={confirm === index} data-empty={!each} onClick={() => put(index)}>
              <small>{index + 1}番</small>
              {each ? chordName(each, book.key) : "空き"}
            </button>
          ))}
        </div>
        <p className="chord-note" role="status">
          {confirm === null ? "押した場所に置きます。" : `${confirm + 1}番は、もう一度押すと入れ替わります。`}
        </p>
      </div>
    </dialog>
  );
}
