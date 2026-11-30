// Dev only: builds the operator viewer as a static site (for the progress link).
//   npx vite build -c dev/operator/vite.config.ts --outDir <dir>
import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  root: __dirname,
  base: "./",
  build: { target: "es2022", emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: process.env.OPERATOR_SITE === "warrior" ? { warrior: resolve(__dirname, "warrior.html") } : process.env.OPERATOR_SITE === "rigged" ? { rigged: resolve(__dirname, "rigged.html") } : { index: resolve(__dirname, "index.html"), archer: resolve(__dirname, "archer.html"), rigged: resolve(__dirname, "rigged.html"), warrior: resolve(__dirname, "warrior.html") } } },
});
