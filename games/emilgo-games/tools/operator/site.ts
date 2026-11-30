// Builds the operator progress site (dev only) into a folder ready to publish: vite build, then
// every .bin or .glb asset (which the host won't serve) becomes <name>.bin.json (base64) and the scripts
// that name it are pointed at the JSON.   tsx tools/operator/site.ts <outDir>
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2];
// the owner's site shows only the current model (the rigged Jungle Beaded Warrior), as its front page
execSync(`npx vite build -c dev/operator/vite.config.ts --outDir ${JSON.stringify(out)}`, { stdio: "inherit", env: { ...process.env, OPERATOR_SITE: "warrior" } });
renameSync(join(out, "warrior.html"), join(out, "index.html"));
const dir = join(out, "assets");
const files = readdirSync(dir);
for (const f of files.filter((x) => x.endsWith(".bin") || x.endsWith(".glb"))) {
  writeFileSync(join(dir, `${f}.json`), JSON.stringify({ b64: readFileSync(join(dir, f)).toString("base64") }));
  rmSync(join(dir, f));
  for (const js of files.filter((x) => x.endsWith(".js"))) {
    const p = join(dir, js);
    const s = readFileSync(p, "utf8");
    if (s.includes(f)) writeFileSync(p, s.split(f).join(`${f}.json`));
  }
}
for (const f of readdirSync(dir)) console.log(f);
