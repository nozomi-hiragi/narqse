import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { BUILD_META } from "../src/pwa/build";

/**
 * Service Workerを使うか。不具合で止めたいときは false にして公開する。
 * 前の版を開いた人の手元でも、次に開いたときに Service Worker と取り込んだファイルが消える。
 */
const WORKER_ENABLED = process.env.NARQSE_WORKER !== "off";

/** 取り込まないもの。スマホ用のページとAI向けの文書は、いつも最新を取らせる。 */
const NETWORK_ONLY = ["phone.html", "qizu/connect.md"];

const read = (name: string) => readFileSync(new URL(`../src/pwa/${name}`, import.meta.url), "utf8");
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data);
const integrity = (data: string | Uint8Array) => `sha256-${sha256(data).digest("base64")}`;

/** 公開するファイルの中身から版の印を決めて index.html に書き、Service Workerを作る。 */
export function pwa(): Plugin {
  return {
    name: "narqse-pwa",
    apply: "build",
    generateBundle: {
      // ほかのプラグインが全部のファイルを出し終えてから数える
      order: "post",
      handler(_options, bundle) {
        const html = bundle["index.html"];
        if (html?.type !== "asset") throw new Error("index.html がありません");
        const source = read(WORKER_ENABLED ? "worker.js" : "worker-off.js");
        const files = Object.values(bundle)
          .filter(({ fileName }) => fileName !== "index.html" && !NETWORK_ONLY.includes(fileName))
          .map((file) => [file.fileName, integrity(file.type === "chunk" ? file.code : file.source)] as const)
          .sort(([a], [b]) => (a < b ? -1 : 1));

        const id = sha256(JSON.stringify([files, String(html.source), source])).digest("hex").slice(0, 12);
        const worker = WORKER_ENABLED ? "on" : "off";
        html.source = String(html.source).replace(
          "<head>",
          `<head>\n    <meta name="${BUILD_META}" content="${id}" data-worker="${worker}" />`,
        );
        const list = [["index.html", integrity(html.source)], ...files];
        const head = WORKER_ENABLED ? `const BUILD = ${JSON.stringify(id)};\nconst FILES = ${JSON.stringify(list)};\n` : "";
        this.emitFile({ type: "asset", fileName: "sw.js", source: head + source });
      },
    },
  };
}
