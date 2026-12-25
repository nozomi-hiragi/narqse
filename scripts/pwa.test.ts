import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterEach, expect, test, vi } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));

async function buildFiles(): Promise<Map<string, string | Uint8Array>> {
  const result = await build({ root, configFile: `${root}vite.config.ts`, configLoader: "runner", logLevel: "error", build: { write: false } });
  const { output } = (Array.isArray(result) ? result[0] : result) as {
    output: { fileName: string; code?: string; source?: string | Uint8Array }[];
  };
  return new Map(output.map((file) => [file.fileName, file.code ?? file.source ?? ""]));
}

afterEach(() => vi.unstubAllEnvs());

test("画面に要るファイルの一覧とハッシュが、公開するものと合っている", { timeout: 30_000 }, async () => {
  const files = await buildFiles();
  const worker = String(files.get("sw.js"));
  const list = JSON.parse(/^const FILES = (.+);$/m.exec(worker)![1]!) as [string, string][];
  for (const [path, integrity] of list) {
    expect(integrity, path).toBe(`sha256-${createHash("sha256").update(files.get(path)!).digest("base64")}`);
  }
  const id = /^const BUILD = "(\w+)";$/m.exec(worker)![1];
  expect(String(files.get("index.html"))).toContain(`<meta name="narqse-build" content="${id}" data-worker="on" />`);

  // スマホ用のページとAI向けの文書は、いつも最新を取らせる
  const left = [...files.keys()].filter((path) => !list.some(([listed]) => listed === path));
  expect(left.sort()).toEqual(["phone.html", "qizu/connect.md", "sw.js"]);
});

test("緊急時は、自分を消すService Workerを出せる", { timeout: 30_000 }, async () => {
  vi.stubEnv("NARQSE_WORKER", "off");
  // 設定はモジュールを読むときに決まるので、読み直す
  vi.resetModules();
  const files = await buildFiles();
  expect(String(files.get("sw.js"))).toContain("registration.unregister()");
  expect(String(files.get("sw.js"))).not.toContain("addEventListener(\"fetch\"");
  expect(String(files.get("index.html"))).toContain('data-worker="off"');
});
