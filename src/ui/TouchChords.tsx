import { CHORD_KEYS } from "../live/chords";
import { Choices } from "./TouchSettings";
import { chordStore, useChords } from "./useChords";

const MODES = [["major", "明るい（長調）"], ["minor", "暗い（短調）"]] as const;
const FOURTHS = [["off", "3つ"], ["on", "4つ（おしゃれな響き）"]] as const;

/** 曲のキーを選び、自分のコードを作る画面へ進むパネル。選んだものは、パソコンの鍵盤の「コード」と共通。 */
export function TouchChords({ onRegister }: { onRegister(): void }) {
  const { key } = useChords();
  const change = (next: Partial<typeof key>) => {
    const book = chordStore.get();
    chordStore.set({ ...book, key: { ...book.key, ...next } });
  };
  return (
    <>
      <Choices
        label="曲の明るさ"
        value={key.minor ? "minor" : "major"}
        options={MODES}
        onSelect={(mode) => change({ minor: mode === "minor" })}
      />
      <Choices
        label="曲のキー（よく合うコードが7つ並びます）"
        value={String(key.root)}
        options={CHORD_KEYS.filter(({ minor }) => minor === key.minor).map(({ root, name }) => [String(root), name.replace(/（.*/, "")] as const)}
        onSelect={(root) => change({ root: Number(root) })}
      />
      <Choices
        label="キーに合うコードの、音の数"
        value={key.sevenths ? "on" : "off"}
        options={FOURTHS}
        onSelect={(sevenths) => change({ sevenths: sevenths === "on" })}
      />
      <div className="touch-choices">
        <span>自分のコード（10個まで）。名前の付いたコードは「全部のコード」から置けます</span>
        <div>
          <button type="button" onClick={onRegister}>コードを作る・編集</button>
        </div>
      </div>
    </>
  );
}
