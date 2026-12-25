import { expect, test } from "vitest";
import { menuKey } from "./menuKeys";

const counts = [3, 2, 4];
const bar = (menu: number) => ({ menu, open: false, item: -1 });
const open = (menu: number, item: number) => ({ menu, open: true, item });

test("閉じているときは、左右とHome/Endでメニュー名を移る", () => {
  expect(menuKey("ArrowLeft", bar(0), counts)).toEqual({ type: "bar", menu: 2 });
  expect(menuKey("ArrowRight", bar(2), counts)).toEqual({ type: "bar", menu: 0 });
  expect(menuKey("Home", bar(1), counts)).toEqual({ type: "bar", menu: 0 });
  expect(menuKey("End", bar(1), counts)).toEqual({ type: "bar", menu: 2 });
});

test("下・Enter・Spaceは最初の項目、上は最後の項目を開く", () => {
  for (const key of ["ArrowDown", "Enter", " "]) {
    expect(menuKey(key, bar(1), counts)).toEqual({ type: "open", menu: 1, item: 0 });
  }
  expect(menuKey("ArrowUp", bar(2), counts)).toEqual({ type: "open", menu: 2, item: 3 });
});

test("開いているときは、上下で項目を回り、左右で隣のメニューを開く", () => {
  expect(menuKey("ArrowDown", open(0, 2), counts)).toEqual({ type: "item", item: 0 });
  expect(menuKey("ArrowUp", open(0, 0), counts)).toEqual({ type: "item", item: 2 });
  expect(menuKey("ArrowDown", open(0, -1), counts)).toEqual({ type: "item", item: 0 });
  expect(menuKey("ArrowUp", open(0, -1), counts)).toEqual({ type: "item", item: 2 });
  expect(menuKey("End", open(2, 0), counts)).toEqual({ type: "item", item: 3 });
  expect(menuKey("ArrowLeft", open(0, 1), counts)).toEqual({ type: "open", menu: 2, item: 0 });
  expect(menuKey("ArrowRight", open(0, 1), [3])).toBeNull();
});

test("Enterで実行、Escで戻る、Tabで抜ける。項目を選んでいなければ実行しない", () => {
  expect(menuKey("Enter", open(0, 1), counts)).toEqual({ type: "activate" });
  expect(menuKey(" ", open(0, -1), counts)).toBeNull();
  expect(menuKey("Escape", open(0, 1), counts)).toEqual({ type: "close" });
  expect(menuKey("Tab", open(0, 1), counts)).toEqual({ type: "leave" });
  expect(menuKey("a", open(0, 1), counts)).toBeNull();
});
