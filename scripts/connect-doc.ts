import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { createCommands } from "../src/core/commands";
import { createHistory } from "../src/core/history";
import { EXAMPLE_SONG } from "../src/core/song";

const PATH = "qizu/connect.md";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").trim();

/** 別の文書を中に入れるため、見出しを1段下げる。コードの中の#は変えない。 */
function nest(markdown: string): string {
  let inCode = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (line.startsWith("```")) inCode = !inCode;
      return !inCode && /^#+ /.test(line) ? `#${line}` : line;
    })
    .join("\n");
}

// 文書を作るためだけの命令。見本の曲を相手にする。
const commands = () =>
  createCommands({
    history: createHistory(EXAMPLE_SONG),
    transport: { play: async () => {}, stop: () => {} },
  });

function songExample(): string {
  const result = commands().find((command) => command.name === "get_song")?.execute({});
  return JSON.stringify(
    result,
    (key, value) => ((key === "drums" || key === "melody" || key === "bass") && Array.isArray(value) ? value.slice(0, 3) : value),
    2,
  );
}

function toolList(): string {
  return commands()
    .map(({ name, description, inputSchema }) => {
      const { $schema: _, ...schema } = inputSchema;
      return `### ${name}\n\n${description}\n\n\`\`\`json\n${JSON.stringify(schema, null, 2)}\n\`\`\``;
    })
    .join("\n\n");
}

/** AIがURL1つで読み切れるように、手順、命令の一覧、仕様、抽象コードを1つにまとめる。 */
export function buildConnectDoc(): string {
  const parts: Record<string, string> = {
    TOOLS: toolList(),
    SONG: songExample(),
    SPEC: nest(read("qizu/SPEC.md")),
    CONTROLLER: nest(read("qizu/controller.md")),
  };
  return `${read("docs/connect.md")
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const part = parts[key];
      if (part === undefined) throw new Error(`docs/connect.md に知らない差し込みがあります: ${key}`);
      return part;
    })
    .replace(/（?\[(SPEC|controller)\.md\]\([^)]*\)）?/g, "（この文書の中にあります）")}\n`;
}

export function connectDoc(): Plugin {
  return {
    name: "narqse-connect-doc",
    configureServer(server) {
      server.middlewares.use(`/${PATH}`, (_request, response) => {
        response.setHeader("Content-Type", "text/markdown; charset=utf-8");
        response.end(buildConnectDoc());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: PATH, source: buildConnectDoc() });
    },
  };
}
