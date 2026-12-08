// Bundles the test tools (load test, the test scripts). Kept apart from the server
// build on purpose: test tools never ship with the server.
import { build } from "esbuild";

for (const name of ["loadtest", "mockvatar", "matchtest", "shoptest", "apicheck", "socialtest", "ranktest", "contenttest", "spacetest", "worldtest", "sharedtest", "ffatest", "cartest", "extrastest", "adstest", "ffaplay", "gunstest", "maxtest", "dirtest", "stepbench", "switchtest", "treasuretest", "solidaudit", "billingtest", "spidertest", "wardtest", "aimtest", "edgetest", "portaltest", "roomopttest"]) {
  await build({
    entryPoints: [`server/scripts/${name}.ts`],
    outfile: `server/dist/${name}.mjs`,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    packages: "external",
    logLevel: "warning",
  });
}
