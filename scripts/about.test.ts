import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, test } from "vitest";
import packageJson from "../package.json";
import type { Licenses } from "../src/about";
import { buildInfo, packageDir, readLibrary } from "./about";

const root = fileURLToPath(new URL("..", import.meta.url));

test("モジュールの名前から、元のパッケージが分かる", () => {
  expect(packageDir("/a/node_modules/react/cjs/react.js")).toBe("/a/node_modules/react");
  expect(packageDir("/a/node_modules/x/node_modules/@s/y/i.js?v=1")).toBe("/a/node_modules/x/node_modules/@s/y");
  expect(packageDir("\0/a/node_modules/react/index.js?commonjs-module")).toBe("/a/node_modules/react");
  expect(packageDir("\0vite/preload-helper.js")).toMatch(/node_modules\/vite$/);
  expect(packageDir("/a/src/main.tsx")).toBeNull();
});

test("Viteのライセンスに、公開版に入らないものを混ぜない", () => {
  const { text } = readLibrary(`${root}node_modules/vite`);
  expect(text).toContain("Permission is hereby granted");
  expect(text).not.toContain("Bundled dependencies");
});

test("バージョンは package.json と同じ", () => {
  expect(buildInfo().version).toBe(packageJson.version);
});

test("公開版に入ったものが、全文つきで一覧に載る", { timeout: 30_000 }, async () => {
  const result = await build({ root, configFile: `${root}vite.config.ts`, configLoader: "runner", logLevel: "error", build: { write: false } });
  const { output } = (Array.isArray(result) ? result[0] : result) as { output: { fileName: string; source?: unknown }[] };
  const file = output.find(({ fileName }) => fileName === "licenses.json");
  const { libraries } = JSON.parse(String(file?.source)) as Licenses;
  const names = libraries.map(({ name }) => name);
  expect(names).toEqual(expect.arrayContaining([...Object.keys(packageJson.dependencies), "scheduler"]));
  for (const { text } of libraries) expect(text.length).toBeGreaterThan(200);
});
