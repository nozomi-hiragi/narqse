import { useState } from "react";
import { solfege } from "../core/song";
import { ROOT_SLOT, ROOT_SOUNDS, typeSlot } from "../live/chordPicker";
import {
  CHORD_KEYS, chordName, chordPitches, COMMON_TYPES, keyChords, MORE_TYPES, typeFeel, typeLabel,
  type Chord, type ChordKey,
} from "../live/chords";
import { MY_CHORD_BASE } from "../live/playKind";
import { ChordDialog } from "./ChordDialog";
import { ChordViewSwitch, PickedName, PickerButtons, SavePickDialog } from "./ChordPicker";
import { PadGroup, type Pad, type PadsProps } from "./Pads";
import { useUiAction } from "./uiActions";
import { chordStore, useChords, useChordView, usePick } from "./useChords";
import "./chords.css";

/** コードのボタンに書くもの。タッチで弾く画面でも使う。 */
export const pad = (slot: number, chord: Chord | null, key: ChordKey): Pad =>
  chord
    ? { slot, name: chordName(chord, key), sub: chordPitches(chord).map(solfege).join("・") }
    : { slot, name: "＋", empty: true };

export function ChordPads({ engine, typing, held, keysOf, press, release }: PadsProps) {
  const book = useChords();
  const view = useChordView();
  const pick = usePick();
  const [saving, setSaving] = useState(false);
  // 登録の画面。開いていなければnull、slot は最初に選ぶ場所
  const [editing, setEditing] = useState<{ slot?: number } | null>(null);
  useUiAction("chords", () => setEditing({}));
  const shared = { typing, held, keysOf, press, release };
  const setKey = (key: ChordKey) => chordStore.set({ ...chordStore.get(), key });

  const dialogs = (
    <>
      {editing && <ChordDialog engine={engine} initialSlot={editing.slot} onClose={() => setEditing(null)} />}
      {saving && <SavePickDialog onClose={() => setSaving(false)} />}
    </>
  );

  if (view === "all") {
    const types = pick.more ? MORE_TYPES : COMMON_TYPES;
    return (
      <div className="chord-pads" data-view="all" data-more={pick.more}>
        <div className="chord-side">
          <ChordViewSwitch />
          <PickedName />
          <span className="chord-actions">
            <PickerButtons onSave={() => setSaving(true)} keysOf={keysOf} />
          </span>
        </div>
        <div className="chord-all">
          <PadGroup
            {...shared}
            className="chord-roots"
            label="ルート"
            pads={ROOT_SOUNDS.map((sound, root) => ({
              slot: ROOT_SLOT + root,
              name: chordName({ root, type: "major", inversion: 0, octave: 3 }),
              sub: sound,
              selected: pick.root === root,
              bass: pick.bass === root,
            }))}
          />
          <PadGroup
            {...shared}
            className="chord-types"
            label="コードの種類"
            pads={types.map((type) => ({ slot: typeSlot(type), name: typeLabel(type), sub: pick.more ? undefined : typeFeel(type) }))}
          />
        </div>
        {dialogs}
      </div>
    );
  }

  return (
    <div className="chord-pads">
      {/* キーボードの並びと同じように、QWERTの段に自分のコードを出す */}
      <div className="chord-row">
        <div className="chord-side">
          <ChordViewSwitch />
          <span className="chord-controls">
            <span className="chord-label">自分のコード</span>
            <button type="button" className="chord-add" onClick={(event) => {
              if (event.detail !== 0) event.currentTarget.blur();
              setEditing({});
            }}>
              コードを作る
            </button>
          </span>
        </div>
        <PadGroup
          {...shared}
          className="chord-mine"
          label="自分のコード"
          pads={book.mine.map((chord, index) => pad(MY_CHORD_BASE + index, chord, book.key))}
          onEmpty={(slot) => setEditing({ slot: slot - MY_CHORD_BASE })}
        />
      </div>
      <div className="chord-row">
        <div className="chord-side">
          <span className="chord-label">キーに合うコード</span>
          <span className="chord-controls">
            <select
              aria-label="曲のキー"
              data-hint="曲のキーを選ぶと、よく合うコードが並びます。"
              value={`${book.key.root}:${book.key.minor}`}
              onChange={(event) => {
                const next = CHORD_KEYS.find(({ root, minor }) => `${root}:${minor}` === event.target.value)!;
                setKey({ ...book.key, root: next.root, minor: next.minor });
                // フォーカスが残ると、次のSpaceが再生にならない
                event.target.blur();
              }}
            >
              {[false, true].map((minor) => (
                <optgroup key={String(minor)} label={minor ? "暗い（短調）" : "明るい（長調）"}>
                  {CHORD_KEYS.filter((each) => each.minor === minor).map((each) => (
                    <option key={each.root} value={`${each.root}:${minor}`}>{each.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <label data-hint="4つ目の音を足して、おしゃれな響きにします。">
              <input type="checkbox" checked={book.key.sevenths} onChange={(event) => {
                setKey({ ...book.key, sevenths: event.target.checked });
                event.target.blur();
              }} />
              4つの音
            </label>
          </span>
        </div>
        <PadGroup
          {...shared}
          label="キーに合うコード"
          pads={keyChords(book.key).map((chord, slot) => pad(slot, chord, book.key))}
        />
      </div>
      {dialogs}
    </div>
  );
}
