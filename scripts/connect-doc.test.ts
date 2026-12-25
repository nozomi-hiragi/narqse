import { expect, test } from "vitest";
import { buildConnectDoc } from "./connect-doc";

test("AIに渡す文書に、手順、命令、仕様、抽象コードがそろっている", () => {
  const doc = buildConnectDoc();
  expect(doc).not.toContain("{{");
  expect(doc).toContain("### set_drum");
  expect(doc).toContain("## qizu（あいず）仕様");
  expect(doc).toContain("## qizuのコントローラーを作る");
  expect(doc).not.toMatch(/\]\((?!https?:)/);
});
