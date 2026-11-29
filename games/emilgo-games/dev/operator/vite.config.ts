// Dev only: builds the operator viewer as a static site (for the progress link).
//   npx vite build -c dev/operator/vite.config.ts --outDir <dir>
import { defineConfig } from "vite";
export default defineConfig({
  root: __dirname,
  base: "./",
  build: { target: "es2022", emptyOutDir: true, assetsInlineLimit: 0 },
});
