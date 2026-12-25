import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import type { BuildInfo, Library, Licenses } from "../src/about";

const PATH = "licenses.json";
const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** ビルドの道具が、公開版の中に自分のコードを足したときの、モジュール名の始まり。 */
const TOOLS = { "\0vite/": "vite", "\0rolldown/": "rolldown" } as const;

function git(...args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    // gitのない場所でも、番号だけで作れるようにする
    return null;
  }
}

export function buildInfo(): BuildInfo {
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
  return { version, commit: git("rev-parse", "--short=7", "HEAD"), date: git("log", "-1", "--format=%cs") };
}

/** モジュールの名前から、元のパッケージのフォルダを求める。自分のコードはnull。 */
export function packageDir(id: string): string | null {
  for (const [prefix, name] of Object.entries(TOOLS)) {
    if (id.startsWith(prefix)) return join(ROOT, "node_modules", name);
  }
  const path = id.replace(/^\0/, "").replace(/\?.*$/, "").replaceAll("\\", "/");
  return /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path)?.[0] ?? null;
}

/** ライセンスの全文がないものは公開できないので、ビルドを止める。 */
export function readLibrary(dir: string): Library {
  const { name, version, license } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Record<string, unknown>;
  const files = readdirSync(dir).filter((file) => /^(licen[cs]e|copying|notice)([.-]|$)/i.test(file)).sort();
  if (typeof name !== "string" || typeof version !== "string" || typeof license !== "string" || files.length === 0) {
    throw new Error(`ライセンスが分かりません: ${dir}`);
  }
  const text = files
    // Viteの文書の後半は、ビルドの道具の中だけで使われ、公開版には入らないもの
    .map((file) => readFileSync(join(dir, file), "utf8").split(/^# Licenses of bundled dependencies$/m)[0]!.trim())
    .join("\n\n");
  return { name, version, license, text };
}

function licenses(dirs: Iterable<string>): string {
  const file = join(ROOT, "LICENSE");
  const result: Licenses = {
    app: existsSync(file) ? readFileSync(file, "utf8").trim() : null,
    libraries: [...new Set(dirs)].map(readLibrary).sort((a, b) => a.name.localeCompare(b.name, "en")),
  };
  return JSON.stringify(result);
}

/** 開発中はまとめたファイルがないので、package-lock.json から求める。 */
function installedDirs(): string[] {
  const { packages } = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as {
    packages: Record<string, { dev?: boolean }>;
  };
  return Object.entries(packages).filter(([path, { dev }]) => path && !dev).map(([path]) => join(ROOT, path));
}

/** 「Narqseについて」に出す、バージョンと、公開版に実際に入ったもののライセンスを用意する。 */
export function about(): Plugin {
  return {
    name: "narqse-about",
    config: () => ({ define: { __BUILD_INFO__: JSON.stringify(buildInfo()) } }),
    configureServer(server) {
      server.middlewares.use(`/${PATH}`, (_request, response) => {
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(licenses(installedDirs()));
      });
    },
    generateBundle(_options, bundle) {
      const dirs = Object.values(bundle)
        .flatMap((file) => (file.type === "chunk" ? Object.entries(file.modules) : []))
        .filter(([, module]) => module.renderedLength > 0)
        .flatMap(([id]) => packageDir(id) ?? []);
      this.emitFile({ type: "asset", fileName: PATH, source: licenses(dirs) });
    },
  };
}
