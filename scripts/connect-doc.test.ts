import { createHmac } from "node:crypto";
import { expect, test } from "vitest";
import { computeProof } from "../qizu/app/client";
import { DEFAULT_URL, endpointOf } from "../qizu/app/websocket";
import { buildConnectDoc } from "./connect-doc";

test("AIに渡す文書に、手順、命令、仕様、抽象コードがそろっている", () => {
  const doc = buildConnectDoc();
  expect(doc).not.toContain("{{");
  expect(doc).toContain("### set_drum");
  expect(doc).toContain("## qizu（あいず）仕様");
  expect(doc).toContain("## qizuのコントローラーを作る");
  expect(doc).not.toMatch(/\]\((?!https?:)/);
});

test("文書だけを読んで計算した証明が、アプリの実装と一致する", async () => {
  const doc = buildConnectDoc();
  const read = (pattern: RegExp) => {
    const found = pattern.exec(doc)?.[1];
    if (!found) throw new Error(`文書にありません: ${pattern}`);
    return found;
  };
  const passphrase = read(/^合言葉 {2,}(\S+)$/m);
  const endpoint = read(/^接続先 {2,}(\S+)$/m);
  const appNonce = read(/^アプリのnonce {2,}(\S+)$/m);
  const controllerNonce = read(/^コントローラーのnonce {2,}(\S+)$/m);
  // 既定の住所につないだアプリが使う接続先と、例が同じ
  expect(endpoint).toBe(endpointOf(DEFAULT_URL));

  for (const [role, name] of [["controller", "コントローラー"], ["app", "アプリ"]] as const) {
    const text = read(new RegExp(`^\\| ${name} \\| \`(.+)\` \\|$`, "m"))
      .replace("<接続先>", endpoint)
      .replace("<アプリのnonce>", appNonce)
      .replace("<コントローラーのnonce>", controllerNonce);
    const proof = createHmac("sha256", Buffer.from(passphrase, "utf8")).update(text, "utf8").digest("base64url");
    expect(proof).toBe(read(new RegExp(`^${name}の証明 {2,}(\\S+)$`, "m")));
    expect(proof).toBe(await computeProof(passphrase, role, endpoint, appNonce, controllerNonce));
  }
});
