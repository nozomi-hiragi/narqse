import { useState } from "react";
import { defaultStorage } from "../storage/autosave";

const KEY = "narqse:major-only";

/** 「ドレミだけ表示」の設定。ブラウザに覚えておく。 */
export function useMajorOnly(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return defaultStorage()?.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  const change = (next: boolean) => {
    setOn(next);
    try {
      defaultStorage()?.setItem(KEY, next ? "1" : "0");
    } catch {
      // 保存できなくても、ページを開いている間は使える
    }
  };
  return [on, change];
}
