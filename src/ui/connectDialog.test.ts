import { expect, test, vi } from "vitest";
import type { Client } from "../../qizu/app/client";
import { connectWith } from "./ConnectDialog";

test("つなぐのを始めても、合言葉の入力欄は消さない（失敗しても打ち直さずに済む）", () => {
  const connect = vi.fn();
  const client = { connect, getState: () => ({ status: "connecting", stage: "open" }) } as unknown as Client;
  const input = { value: "AAECAwQFBgcICQoLDA0ODw" };
  connectWith(client, "ws://127.0.0.1:47800/qizu", input);
  expect(connect).toHaveBeenCalledWith("ws://127.0.0.1:47800/qizu", "AAECAwQFBgcICQoLDA0ODw");
  expect(input.value).toBe("AAECAwQFBgcICQoLDA0ODw");
});
