// 新しい版の確認と、更新。勝手には読み込み直さず、利用者が選んだときだけ更新する。

export type UpdatePhase =
  | "idle"
  | "checking"
  /** 新しい版を取り込んでいる。 */
  | "downloading"
  | "latest"
  /** 新しい版の用意ができていて、apply で更新できる。 */
  | "ready"
  | "applying"
  /** ネットワークにつながらないなどで、確かめられなかった。 */
  | "offline"
  /** 新しい版はあるが、取り込めなかった。公開の途中など。 */
  | "failed"
  /** 開発中など、更新のしくみがない。 */
  | "unavailable";

export interface UpdateState {
  readonly phase: UpdatePhase;
  /** 更新しなかった理由。 */
  readonly message: string | null;
}

export interface Updates {
  getState(): UpdateState;
  subscribe(listener: () => void): () => void;
  /** quiet なら、新しい版が見つかったときと最新だったときだけ状態を変える。 */
  check(quiet?: boolean): Promise<void>;
  apply(): Promise<void>;
}

type Worker = Pick<ServiceWorker, "state" | "postMessage" | "addEventListener" | "removeEventListener">;
export interface Registration {
  readonly installing: Worker | null;
  readonly waiting: Worker | null;
  readonly active: Worker | null;
  update(): Promise<unknown>;
}

interface Deps {
  /** 開いているページの版。 */
  pageId: string | null;
  /** Service Workerを登録する。使えない環境では null。 */
  register(): Promise<Registration | null>;
  /** 今開き直したら出てくる版。確かめられなければ null。 */
  nextId(): Promise<string | null>;
  /** 今は更新できない理由。更新してよければ null。曲の保存もここで済ませる。 */
  prepare(): string | null;
  reload(): void;
  activateTimeoutMs?: number;
}

/** 条件に合う状態になるまで待つ。だめになるか、時間が過ぎたら false。 */
function reaches(worker: Worker, states: readonly ServiceWorkerState[], timeoutMs?: number): Promise<boolean> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: boolean) => {
      clearTimeout(timer);
      worker.removeEventListener("statechange", look);
      resolve(result);
    };
    const look = () => {
      if (states.includes(worker.state)) finish(true);
      else if (worker.state === "redundant") finish(false);
    };
    worker.addEventListener("statechange", look);
    if (timeoutMs !== undefined) timer = setTimeout(() => finish(false), timeoutMs);
    look();
  });
}

export function createUpdates({ pageId, register, nextId, prepare, reload, activateTimeoutMs = 10_000 }: Deps): Updates {
  let state: UpdateState = { phase: pageId === null ? "unavailable" : "idle", message: null };
  const listeners = new Set<() => void>();
  const set = (phase: UpdatePhase, message: string | null = null) => {
    if (state.phase === phase && state.message === message) return;
    state = { phase, message };
    for (const listener of [...listeners]) listener();
  };

  // 登録に失敗しても、開き直すだけの更新はできる
  const registered = pageId === null ? Promise.resolve(null) : register().catch(() => null);
  let looking: Promise<UpdatePhase> | null = null;

  async function look(): Promise<UpdatePhase> {
    const registration = await registered;
    let reached = true;
    if (registration) {
      try {
        await registration.update();
      } catch {
        reached = false;
      }
      const { installing } = registration;
      if (installing && state.phase === "checking") set("downloading");
      const stored = !installing || (await reaches(installing, ["installed", "activated"]));
      if (registration.waiting) return "ready";
      if (!stored && registration.active) return "failed";
    }
    // 別のタブが更新したときや、Service Workerのない環境では、開き直すだけで新しくなる
    const next = await nextId();
    if (next !== null && next !== pageId) return "ready";
    return reached && next !== null ? "latest" : "offline";
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async check(quiet = false) {
      if (state.phase === "unavailable" || state.phase === "applying") return;
      if (!quiet && state.phase !== "downloading") set("checking");
      looking ??= look().finally(() => {
        looking = null;
      });
      const result = await looking;
      if (phaseNow() === "applying" || (quiet && (result === "offline" || result === "failed"))) return;
      set(result);
    },
    async apply() {
      if (state.phase !== "ready") return;
      const reason = prepare();
      if (reason !== null) return set("ready", reason);
      set("applying");
      const waiting = (await registered)?.waiting;
      if (waiting) {
        const activated = reaches(waiting, ["activated"], activateTimeoutMs);
        waiting.postMessage("skip-waiting");
        if (!(await activated)) {
          return set("ready", "更新できませんでした。Narqseを開いているタブを全部閉じてから、開き直してください。");
        }
      }
      // 待っている間に弾いたり変えたりした分も、保存してから開き直す
      const late = prepare();
      if (late !== null) return set("ready", late);
      reload();
    },
  };

  // 待っている間に変わることを、型の絞り込みに忘れさせない
  function phaseNow(): UpdatePhase {
    return state.phase;
  }
}
