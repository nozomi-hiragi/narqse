import type { Autosave, Engine, Recorder } from "../core/types";
import { nextBuildId, pageBuild } from "./build";
import { createInstaller, type Installer } from "./install";
import { createUpdates, type Updates } from "./updates";

/** 静かな確認の間隔。タブに戻ってきたときに、これだけ過ぎていれば確かめる。 */
const QUIET_INTERVAL_MS = 60 * 60 * 1000;

export interface Pwa {
  updates: Updates;
  installer: Installer;
}

interface Deps {
  autosave: Autosave;
  engine: Pick<Engine, "isPlaying">;
  recorder: Pick<Recorder, "getState">;
}

const loaded = () =>
  document.readyState === "complete"
    ? Promise.resolve()
    : new Promise<void>((resolve) => window.addEventListener("load", () => resolve(), { once: true }));

/** 公開版だけで働く。開発中は Service Worker を登録しない。 */
export function startPwa({ autosave, engine, recorder }: Deps): Pwa {
  const build = pageBuild();
  const installer = createInstaller(build !== null);
  const updates = createUpdates({
    pageId: build?.id ?? null,
    async register() {
      if (!build?.worker || !navigator.serviceWorker) return null;
      // 最初の表示の邪魔をしない
      await loaded();
      return navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
    },
    nextId: nextBuildId,
    prepare() {
      if (recorder.getState().phase !== "idle") return "録音中です。録音が終わってから、もう一度押してください。";
      if (engine.isPlaying()) return "再生中です。停止してから、もう一度押してください。";
      autosave.flush();
      return autosave.getStatus() === "saved"
        ? null
        : "曲を保存できないため、更新しませんでした。先に「曲をファイルに書き出す」で残してください。";
    },
    reload: () => location.reload(),
  });
  if (build === null) return { updates, installer };

  let lastCheck = 0;
  const checkQuietly = () => {
    lastCheck = Date.now();
    void updates.check(true);
  };
  checkQuietly();
  // 別のタブが更新したとき
  navigator.serviceWorker?.addEventListener("controllerchange", checkQuietly);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - lastCheck > QUIET_INTERVAL_MS) checkQuietly();
  });
  return { updates, installer };
}
