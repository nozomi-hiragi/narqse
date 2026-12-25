// 「アプリとして入れる」。ブラウザが用意した確認を出すか、手順を見せる。

/** prompt はブラウザの確認を出せる。ios と mac は、利用者がSafariなどのメニューから入れる。 */
export type InstallWay = "none" | "prompt" | "ios" | "mac";

export interface Installer {
  getWay(): InstallWay;
  subscribe(listener: () => void): () => void;
  /** ブラウザの確認を出す。利用者の操作の中から呼ぶ。 */
  prompt(): Promise<void>;
}

/** 手で入れられる環境か。 */
export function manualWay(userAgent: string, maxTouchPoints: number): "none" | "ios" | "mac" {
  // iPadのSafariは、Macと名乗る
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ios";
  // 「Dockに追加」は、macOS Sonoma（Safari 17）から
  const safari = /Macintosh.*Version\/(\d+).*Safari\//.exec(userAgent);
  return safari && Number(safari[1]) >= 17 ? "mac" : "none";
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** 確認の用意ができた合図は早く届くので、画面を作る前に呼ぶ。available は公開版か。 */
export function createInstaller(available: boolean): Installer {
  let event: InstallPromptEvent | null = null;
  let way: InstallWay = available && !isInstalled() ? manualWay(navigator.userAgent, navigator.maxTouchPoints) : "none";
  const listeners = new Set<() => void>();
  const set = (next: InstallWay) => {
    way = next;
    for (const listener of [...listeners]) listener();
  };

  if (available) {
    window.addEventListener("beforeinstallprompt", (raw) => {
      // ブラウザの案内を勝手に出さず、メニューから選んだときに出す
      raw.preventDefault();
      event = raw as InstallPromptEvent;
      set("prompt");
    });
    window.addEventListener("appinstalled", () => {
      event = null;
      set("none");
    });
  }

  return {
    getWay: () => way,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async prompt() {
      // 1つの合図で出せるのは1回だけ。断られたら、ブラウザが次の合図をくれるまで隠す
      const current = event;
      event = null;
      if (!current) return;
      set("none");
      await current.prompt();
    },
  };
}
