// Bundles the server (and the shared referee it imports) into one ES module.
//   node server/build.mjs          → server/dist/index.mjs
//   node server/build.mjs --watch  → rebuild + restart on change (development)
import { spawn } from "node:child_process";
import { context, build } from "esbuild";

const watch = process.argv.includes("--watch");
const options = {
  entryPoints: ["server/src/index.ts"],
  outfile: "server/dist/index.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "external", // ws stays a real dependency, installed next to the bundle
  sourcemap: true,
  logLevel: "info",
};

if (!watch) {
  await build(options);
  // v4: the room directory, its own small service.
  await build({ ...options, entryPoints: ["server/src/dirMain.ts"], outfile: "server/dist/directory.mjs" });
  // v6 max (3.12): the profile service, its own small service (PROFILE_URL on the nodes points at it).
  await build({ ...options, entryPoints: ["server/src/profileMain.ts"], outfile: "server/dist/profiles.mjs" });
  // v8 (B2): the commerce service (the shop, billboards, the portal and payments; COMMERCE_URL on the nodes).
  await build({ ...options, entryPoints: ["server/src/commerceMain.ts"], outfile: "server/dist/commerce.mjs" });
} else {
  let child = null;
  const restart = () => {
    if (child) child.kill("SIGTERM");
    child = spawn(process.execPath, ["--enable-source-maps", options.outfile], { stdio: "inherit" });
  };
  const ctx = await context({
    ...options,
    plugins: [{ name: "restart", setup: (b) => b.onEnd((r) => !r.errors.length && restart()) }],
  });
  await ctx.watch();
}
