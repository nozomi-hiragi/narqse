import { expect, test, vi } from "vitest";
import { manualWay } from "./install";
import { createUpdates, type Registration } from "./updates";

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = "installing";
  postMessage = vi.fn();
  to(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

type FakeRegistration = { -readonly [K in keyof Registration]: Registration[K] };

function setUp({ next = "old" as string | null, worker = true } = {}) {
  const registration: FakeRegistration = {
    installing: null,
    waiting: null,
    active: new FakeWorker(),
    update: vi.fn(async () => {}),
  };
  const env = { next, blocked: null as string | null };
  const reload = vi.fn();
  const updates = createUpdates({
    pageId: "old",
    register: async () => (worker ? registration : null),
    nextId: async () => env.next,
    prepare: () => env.blocked,
    reload,
    activateTimeoutMs: 20,
  });
  /** 新しい版が見つかったことにする。 */
  const found = () => {
    const installing = new FakeWorker();
    registration.update = vi.fn(async () => {
      registration.installing = installing;
    });
    return installing;
  };
  const settle = (installing: FakeWorker, ok: boolean) => {
    registration.installing = null;
    if (ok) registration.waiting = installing;
    installing.to(ok ? "installed" : "redundant");
  };
  return { updates, registration, env, reload, found, settle };
}

test("新しい版がなければ、最新と伝える", async () => {
  const { updates } = setUp();
  await updates.check();
  expect(updates.getState()).toEqual({ phase: "latest", message: null });
});

test("新しい版を取り込み終えたら更新でき、頼むまで読み込み直さない", async () => {
  const { updates, found, settle, reload } = setUp();
  const installing = found();
  const checking = updates.check();
  await vi.waitFor(() => expect(updates.getState().phase).toBe("downloading"));
  settle(installing, true);
  await checking;
  expect(updates.getState().phase).toBe("ready");
  expect(installing.postMessage).not.toHaveBeenCalled();

  installing.postMessage.mockImplementation(() => installing.to("activated"));
  await updates.apply();
  expect(installing.postMessage).toHaveBeenCalledWith("skip-waiting");
  expect(reload).toHaveBeenCalledOnce();
});

test("録音中などは更新せず、理由を伝える", async () => {
  const { updates, env, reload } = setUp({ next: "new" });
  await updates.check();
  env.blocked = "録音中です";
  await updates.apply();
  expect(updates.getState()).toEqual({ phase: "ready", message: "録音中です" });
  env.blocked = null;
  await updates.apply();
  expect(reload).toHaveBeenCalledOnce();
});

test("切り替わらないときは、読み込み直さずに伝える", async () => {
  const { updates, registration, reload } = setUp();
  registration.waiting = new FakeWorker();
  await updates.check();
  await updates.apply();
  expect(updates.getState().phase).toBe("ready");
  expect(updates.getState().message).toContain("全部閉じて");
  expect(reload).not.toHaveBeenCalled();
});

test("公開の途中などで取り込めなければ、手で確かめたときだけ伝える", async () => {
  for (const quiet of [true, false]) {
    const { updates, found, settle } = setUp();
    const installing = found();
    const checking = updates.check(quiet);
    await vi.waitFor(() => expect(installing).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve));
    settle(installing, false);
    await checking;
    expect(updates.getState().phase).toBe(quiet ? "idle" : "failed");
  }
});

test("つながらないときは確かめられないと伝え、用意のできた版はそのまま更新できる", async () => {
  const { updates, registration } = setUp({ next: null });
  registration.update = async () => {
    throw new TypeError("offline");
  };
  await updates.check();
  expect(updates.getState().phase).toBe("offline");
  registration.waiting = new FakeWorker();
  await updates.check();
  expect(updates.getState().phase).toBe("ready");
});

test("Service Workerがなくても、新しい版を見つけて開き直せる", async () => {
  const { updates, reload } = setUp({ worker: false, next: "new" });
  await updates.check();
  expect(updates.getState().phase).toBe("ready");
  await updates.apply();
  expect(reload).toHaveBeenCalledOnce();
});

test("手で入れる環境を見分ける", () => {
  const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  expect(manualWay(safari, 0)).toBe("mac");
  expect(manualWay(safari, 5)).toBe("ios");
  expect(manualWay("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe("ios");
  expect(manualWay("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0", 0)).toBe("none");
  expect(manualWay("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 0)).toBe("none");
});
