/** 鍵盤、ドラム、格子のボタンを作る。指は fingers.ts が追う。 */
import { DRUM_SHORT_NAMES, DRUM_SOUNDS } from "../core/drums";
import type { Kind } from "./fingers";
import { isBlackNote, noteName } from "./layout";

export interface DrawOptions {
  /** 番号0の音が何オクターブ目か。渡すと、ドに「ド4」のように数字を付ける。 */
  octave?: number;
}

const label = (note: number, { octave }: DrawOptions) =>
  octave !== undefined && note % 12 === 0 ? `${noteName(note)}${octave + note / 12}` : noteName(note);

function button(className: string, kind: Kind, value: number, text: string): HTMLButtonElement {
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

/** drums はドラムの番号を、行の順に。 */
export function drawPads(box: HTMLElement, drums: readonly number[] = [0, 1, 2, 3]): void {
  const count = drums.length;
  const cols = count === 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
  box.dataset.cols = String(cols);
  box.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  box.style.gridTemplateRows = `repeat(${Math.ceil(count / cols)}, minmax(0, 1fr))`;
  box.replaceChildren(...drums.map((drum) => button("pad", "drum", drum, DRUM_SHORT_NAMES[DRUM_SOUNDS[drum]!])));
}

export interface ChordGroup {
  label: string;
  cols: number;
  /** value は番号、sub は鳴る音の名前。 */
  chords: readonly { value: number; name: string; sub: string }[];
}

/** 見出しを付けた組ごとに、コードのボタンを並べる。どの組でも、1段の高さをそろえる。 */
export function drawChords(box: HTMLElement, groups: readonly ChordGroup[]): void {
  box.replaceChildren(
    ...groups.flatMap(({ label: title, cols, chords }) => {
      const heading = document.createElement("span");
      heading.className = "chords-label";
      heading.textContent = title;
      if (chords.length === 0) return [heading];
      const group = document.createElement("div");
      group.className = "chords-group";
      group.role = "group";
      group.ariaLabel = title;
      group.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      group.style.flexGrow = String(Math.ceil(chords.length / cols));
      group.append(...chords.map(chordButton));
      return [heading, group];
    }),
  );
}

function chordButton({ value, name, sub }: ChordGroup["chords"][number]): HTMLButtonElement {
  const element = button("chord-pad", "chord", value, "");
  const strong = document.createElement("b");
  strong.textContent = name;
  element.append(strong);
  if (sub) {
    const small = document.createElement("small");
    small.textContent = sub;
    element.append(small);
  }
  return element;
}

/** 全部のコード。左にルート、右に種類を、横に並べる。 */
export function drawPicker(box: HTMLElement, sides: readonly ChordGroup[]): void {
  box.replaceChildren(
    ...sides.map(({ label, cols, chords }) => {
      const group = document.createElement("div");
      group.className = "chords-group";
      group.role = "group";
      group.ariaLabel = label;
      group.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      group.style.flexGrow = String(cols);
      group.append(...chords.map(chordButton));
      return group;
    }),
  );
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
