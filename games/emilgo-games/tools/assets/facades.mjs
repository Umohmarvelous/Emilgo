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
// Out: assets-site/lib/tex/{aptFacade,facFacade}.{a,n}.{256,512,1024}.jpg (the library's texture names), then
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
