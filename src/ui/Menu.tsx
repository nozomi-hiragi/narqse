import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { menuKey } from "./menuKeys";
import "./menu.css";

export interface MenuItem {
  type?: "item";
  label: string;
  run(): void;
  shortcut?: string;
  disabled?: boolean;
  /** 指定すると、入り切りできる項目になる。 */
  checked?: boolean;
  /** 接続中などの印。押しても切り替わらない。 */
  marked?: boolean;
}

export type MenuEntry = MenuItem | { type: "separator" } | { type: "heading"; label: string };

export interface Menu {
  id: string;
  label: ReactNode;
  /** 記号だけのメニュー名の読み上げ。 */
  name?: string;
  marked?: boolean;
  /** 知らせがあるときの読み上げ。角に点を出す。 */
  notice?: string;
  entries: readonly MenuEntry[];
}

const isItem = (entry: MenuEntry): entry is MenuItem => entry.type === undefined || entry.type === "item";

const blurActive = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};

/** 小さなメニューバー。メニューが1つだけなら、メニューボタンになる。 */
export function MenuBar({ menus, label }: { menus: readonly Menu[]; label: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [item, setItem] = useState(-1);
  /** Tabで止まるメニュー名。 */
  const [current, setCurrent] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const items = open === null ? [] : menus[open]!.entries.filter(isItem);

  const show = (menu: number, at: number) => {
    setOpen(menu);
    setCurrent(menu);
    setItem(at);
  };
  /** キーで閉じたらメニュー名へ戻し、マウスで閉じたらフォーカスを残さない。 */
  const close = (back: "button" | "none") => {
    if (open !== null && back === "button") buttons.current[open]?.focus();
    else blurActive();
    setOpen(null);
  };
  // ファイル選択や音の用意には利用者の操作が要るので、押した処理の中でそのまま実行する
  const activate = (target: MenuItem, back: "button" | "none") => {
    if (target.disabled) return;
    close(back);
    target.run();
  };

  // 画面からはみ出さない場所に置く
  useLayoutEffect(() => {
    if (open === null) return;
    const place = () => {
      const menu = menuRef.current;
      const button = buttons.current[open];
      if (!menu || !button) return;
      const rect = button.getBoundingClientRect();
      menu.style.top = `${rect.bottom}px`;
      menu.style.maxHeight = `${window.innerHeight - rect.bottom - 8}px`;
      menu.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 4))}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useLayoutEffect(() => {
    if (open === null) return;
    const menu = menuRef.current;
    // 項目を選んでいない間もメニューに置き、Spaceなどが曲の操作にならないようにする
    const target = item < 0 ? menu : menu?.querySelectorAll<HTMLElement>("button")[item];
    target?.focus();
  }, [open, item]);

  useEffect(() => {
    if (open === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      blurActive();
      setOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 開いている間は、再生やヘルプのキーに届かないようにする
    if (open !== null) event.stopPropagation();
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const menu = open ?? buttons.current.indexOf(event.target as HTMLButtonElement);
    if (menu < 0) return;
    const move = menuKey(
      event.key,
      { menu, open: open !== null, item },
      menus.map(({ entries }) => entries.filter(isItem).length),
    );
    // Tab以外は、ページのスクロールやボタンのクリックにしない
    if (event.key !== "Tab" && (move || (open !== null && event.key === " "))) event.preventDefault();
    if (!move) return;
    event.stopPropagation();
    switch (move.type) {
      case "bar":
        setCurrent(move.menu);
        buttons.current[move.menu]?.focus();
        break;
      case "open":
        show(move.menu, move.item);
        break;
      case "item":
        setItem(move.item);
        break;
      case "activate":
        if (items[item] && !event.repeat) activate(items[item], "button");
        break;
      case "close":
      case "leave":
        close("button");
        break;
    }
  };

  let index = -1;
  return (
    <div
      ref={rootRef}
      className="menubar"
      role={menus.length > 1 ? "menubar" : undefined}
      aria-label={menus.length > 1 ? label : undefined}
      onKeyDown={onKeyDown}
      // Spaceはkeyupでボタンが押されるブラウザがある
      onKeyUp={(event) => {
        if (event.key === " ") event.preventDefault();
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(null);
      }}
    >
      {menus.map((menu, at) => (
        <button
          key={menu.id}
          ref={(element) => {
            buttons.current[at] = element;
          }}
          type="button"
          role={menus.length > 1 ? "menuitem" : undefined}
          className="menu-title"
          aria-haspopup="menu"
          aria-expanded={open === at}
          aria-label={menu.name ? `${menu.name}${menu.marked ? "（接続中）" : ""}${menu.notice ? `（${menu.notice}）` : ""}` : undefined}
          tabIndex={at === Math.min(current, menus.length - 1) ? 0 : -1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            if (open === at) close(event.detail === 0 ? "button" : "none");
            else show(at, event.detail === 0 ? 0 : -1);
          }}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse" && open !== null && open !== at) show(at, -1);
          }}
        >
          {menu.label}
          {menu.notice && <span className="menu-notice" aria-hidden="true" />}
          {menu.marked && (
            <span className="menu-mark">
              <span aria-hidden="true">✓</span>
              <span className="menu-sr">接続中</span>
            </span>
          )}
        </button>
      ))}
      {open !== null && (
        <div ref={menuRef} className="menu" role="menu" aria-label={menus[open]!.name ?? String(menus[open]!.label)} tabIndex={-1}>
          {menus[open]!.entries.map((entry, key) => {
            if (entry.type === "separator") return <div key={key} className="menu-separator" role="separator" />;
            if (entry.type === "heading") {
              return (
                <div key={key} className="menu-heading" role="presentation">
                  {entry.label}
                </div>
              );
            }
            const at = ++index;
            const check = entry.checked !== undefined;
            return (
              <button
                key={key}
                type="button"
                className="menu-item"
                role={check ? "menuitemcheckbox" : "menuitem"}
                aria-checked={check ? entry.checked : undefined}
                aria-disabled={entry.disabled || undefined}
                tabIndex={-1}
                onFocus={() => setItem(at)}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setItem(at);
                }}
                onClick={(event) => activate(entry, event.detail === 0 ? "button" : "none")}
              >
                <span className="menu-check" aria-hidden="true">{entry.checked || entry.marked ? "✓" : ""}</span>
                <span className="menu-label">
                  {entry.label}
                  {entry.marked && "（接続中）"}
                </span>
                {entry.shortcut && <span className="menu-shortcut">{entry.shortcut}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
