import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { connectDoc } from "./scripts/connect-doc";

export default defineConfig({
  // GitHub Pagesの /narqse/ のような、途中の場所でも動くようにする。
  base: "./",
  plugins: [react(), connectDoc()],
});
