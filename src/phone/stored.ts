/** 選んだ設定をスマホに覚える。画面の部品（React）を読み込まないために、ui/store.ts は使わない。 */
export function createStore<T extends string>(key: string, initial: T, parse: (text: string | null) => T | null) {
  let value = initial;
  try {
    value = parse(localStorage.getItem(key)) ?? initial;
  } catch {
    // 読めなければ、最初の値で始める
  }
  return {
    get: () => value,
    set(next: T): void {
      value = next;
      try {
        localStorage.setItem(key, next);
      } catch {
        // 覚えられなくても、今回は使える
      }
    },
  };
}
