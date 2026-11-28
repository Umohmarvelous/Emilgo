// v9 (the owner: "use the realistic buildings like the b3, b4"): two wall textures baked from Poly Haven's CC0
// modular facade kits, for the storey blocks and the industrial sheds (art.ts "apartment", "factory"): one 3 m bay of
// each kit (its wall with a window) rendered square on, lit, and its relief (normals). No extra triangles: the
// buildings stay boxes, the photo of the real thing on them.
//
//   node tools/assets/pipeline.mjs fetch   (modular_urban_apartments_facade, modular_factory_facade in vital.json)
//   npx vite --port 5173, then:
//   VIEW=1024x1024 GPU=1 node dev/cdp.mjs http://localhost:5173/dev/facades.html <dir> tools/assets/facades.cdp.json
//   node tools/assets/facades.mjs <dir>
//
// Out: assets-site/lib/tex/{aptFacade,facFacade}.{a,n}.{256,512,1024}.jpg (the library's texture names) and
// chainFence.webp (a chain-link panel, 1.91 × 2.37 m, see-through), then
// `npx tsx tools/assets/atlases.ts` bakes them into the wall atlas's third row.

import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const TEX = join(here, "../../assets-site/lib/tex");
const dir = process.argv[2];
if (!dir) {
  console.log("usage: node tools/assets/facades.mjs <dir with aptA.png aptN.png facA.png facN.png>");
  process.exit(1);
}
for (const [src, name] of [["apt", "aptFacade"], ["fac", "facFacade"]]) {
  for (const kind of ["a", "n"]) {
    for (const size of [256, 512, 1024]) {
      let img = sharp(join(dir, `${src}${kind.toUpperCase()}.png`)).resize(size, size);
      // The apartment's render, near neutral and light: each block's own tint (art.ts WALLS) gives its colour.
      if (src === "apt" && kind === "a") img = img.modulate({ saturation: 0.3, brightness: 1.5 });
      await img.jpeg({ quality: kind === "a" ? 86 : 92 }).toFile(join(TEX, `${name}.${kind}.${size}.jpg`));
    }
  }
  console.log(name);
}
// v9 (B8): the chain-link panel: the 1k kit keeps the wire's see-through only as darkness, so the gaps' alpha comes
// from brightness (dark → clear, the bright wire and frame stay).
{
  const { data, info } = await sharp(join(dir, "fenceA.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const l = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    data[i + 3] = Math.round(Math.min(data[i + 3], Math.max(0, Math.min(1, (l - 38) / 40)) * 255));
  }
  await sharp(data, { raw: info }).webp({ quality: 82, alphaQuality: 90 }).toFile(join(TEX, "chainFence.webp"));
  console.log("chainFence");
}
