/** キー操作で、メニューの次にどこへ動くかを決める。 */
export interface MenuPosition {
  /** メニューバーの何番目か。 */
  menu: number;
  open: boolean;
  /** 開いたメニューの何番目の項目か。-1は、どの項目も選んでいない。 */
  item: number;
}

export type MenuMove =
  | { type: "bar"; menu: number }
  | { type: "open"; menu: number; item: number }
  | { type: "item"; item: number }
  | { type: "activate" }
  /** 閉じて、開いたボタンへ戻る。 */
  | { type: "close" }
  /** 閉じて、Tabの移動はブラウザに任せる。 */
  | { type: "leave" };

const wrap = (index: number, length: number) => (index + length) % length;

/** counts は、メニューごとの項目の数（区切り線と見出しは数えない）。何もしないキーは null。 */
export function menuKey(key: string, at: MenuPosition, counts: readonly number[]): MenuMove | null {
  const menus = counts.length;
  const items = counts[at.menu] ?? 0;
  const side = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  if (!at.open) {
    if (side) return { type: "bar", menu: wrap(at.menu + side, menus) };
    if (key === "Home") return { type: "bar", menu: 0 };
    if (key === "End") return { type: "bar", menu: menus - 1 };
    if (key === "ArrowDown" || key === "Enter" || key === " ") return { type: "open", menu: at.menu, item: 0 };
    if (key === "ArrowUp") return { type: "open", menu: at.menu, item: items - 1 };
    return null;
  }
  if (side) return menus > 1 ? { type: "open", menu: wrap(at.menu + side, menus), item: 0 } : null;
  switch (key) {
    case "ArrowDown":
      return { type: "item", item: wrap(at.item + 1, items) };
    case "ArrowUp":
      return { type: "item", item: at.item < 0 ? items - 1 : wrap(at.item - 1, items) };
    case "Home":
      return { type: "item", item: 0 };
    case "End":
      return { type: "item", item: items - 1 };
    case "Enter":
    case " ":
      return at.item < 0 ? null : { type: "activate" };
    case "Escape":
      return { type: "close" };
    case "Tab":
      return { type: "leave" };
    default:
      return null;
  }
}
