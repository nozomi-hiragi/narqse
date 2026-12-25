/** 鍵盤、ドラム、格子のボタンを作る。指は fingers.ts が追う。 */
import { isBlackNote, noteName } from "./layout";

const DRUM_NAMES = ["バスドラム", "スネア", "ハイハット", "クラップ"];

export interface DrawOptions {
  /** 番号0の音が何オクターブ目か。渡すと、ドに「ド4」のように数字を付ける。 */
  octave?: number;
}

const label = (note: number, { octave }: DrawOptions) =>
  octave !== undefined && note % 12 === 0 ? `${noteName(note)}${octave + note / 12}` : noteName(note);

function button(className: string, kind: "note" | "drum", value: number, text: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.dataset.kind = kind;
  element.dataset.value = String(value);
  element.textContent = text;
  return element;
}

export function drawKeys(box: HTMLElement, range: { notes: readonly number[] }, whites: number, options: DrawOptions = {}): void {
  let left = 0;
  box.replaceChildren(
    ...range.notes.map((note) => {
      const black = isBlackNote(note);
      const key = button(black ? "key black" : "key", "note", note, label(note, options));
      if (black) {
        key.style.left = `${(left / whites) * 100}%`;
        key.style.width = `${(100 / whites) * 0.66}%`;
        // 右端の黒鍵は、はみ出さないように内側へ寄せる
        if (left === whites) key.classList.add("edge");
      } else {
        left++;
      }
      return key;
    }),
  );
}

export function drawPads(box: HTMLElement): void {
  box.replaceChildren(...DRUM_NAMES.map((name, drum) => button("pad", "drum", drum, name)));
}

export function drawGrid(box: HTMLElement, cells: readonly (readonly (number | null)[])[], options: DrawOptions = {}): void {
  box.style.gridTemplateColumns = `repeat(${cells[0]?.length ?? 1}, minmax(0, 1fr))`;
  box.style.gridTemplateRows = `repeat(${cells.length}, minmax(0, 1fr))`;
  box.replaceChildren(
    ...cells.flat().map((note) => {
      if (note === null) return document.createElement("span");
      const tone = isBlackNote(note) ? " sharp" : note % 12 === 0 ? " root" : "";
      return button(`grid-key${tone}`, "note", note, label(note, options));
    }),
  );
}
