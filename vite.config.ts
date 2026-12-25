import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { about } from "./scripts/about";
import { connectDoc } from "./scripts/connect-doc";

export default defineConfig({
  // GitHub Pagesの /narqse/ のような、途中の場所でも動くようにする。
  base: "./",
  plugins: [react(), connectDoc(), about()],
  // スマホ用の演奏画面（phone.html）は別のページにして、PC側の部品を読み込ませない。
  build: { rollupOptions: { input: ["index.html", "phone.html"] } },
});
