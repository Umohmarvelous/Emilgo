// v9 (the owner: "use the realistic buildings like the b1 ... replacing them with what we have"): the Family House
// Collection (Miloslav Číž, CC0, opengameart.org/content/family-house-collection) for the game: its six baked houses
// (one shared texture each, three wall variants: a, b, c), scaled to metres, each standing on y = 0 centred on its
// footprint, front door to +z (as the game's prefabs face).
//
//   download https://opengameart.org/sites/default/files/houses_oga_0.zip, unzip into tools/assets/in/oga_houses/
//   node tools/assets/houses.mjs
//
// Out: assets-site/lib/houses/houses.glb (six meshes, house1 … house6: position, normal, uv; about 4,000 triangles in
// all) and atlas.{512,1024}.webp (the three wall variants side by side). Prints each house's size, which src/maps/open/prefabs.ts HOUSE_MODELS keeps
// (the server's solids come from those numbers, so they must agree).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const IN = join(here, "in/oga_houses");
const OUT = join(here, "../../assets-site/lib/houses");
/** The models are in tenths of a house: three times up, they stand 4.7–6.4 m tall, 6–12 m across. */
const SCALE = 3;

mkdirSync(OUT, { recursive: true });

function parse(file) {
  const v = [];
  const vt = [];
  const vn = [];
  const pos = [];
  const uv = [];
  const nrm = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const p = line.trim().split(/\s+/);
    if (p[0] === "v") v.push(p.slice(1, 4).map(Number));
    else if (p[0] === "vt") vt.push(p.slice(1, 3).map(Number));
    else if (p[0] === "vn") vn.push(p.slice(1, 4).map(Number));
    else if (p[0] === "f") {
      const corners = p.slice(1).map((c) => c.split("/").map((x) => (x ? Number(x) - 1 : -1)));
      // A fan: the faces are convex quads and triangles.
      for (let i = 1; i + 1 < corners.length; i++) {
        for (const c of [corners[0], corners[i], corners[i + 1]]) {
          pos.push(...v[c[0]]);
          uv.push(...(c[1] >= 0 ? [vt[c[1]][0], 1 - vt[c[1]][1]] : [0, 0]));
          nrm.push(...(c[2] >= 0 ? vn[c[2]] : [0, 1, 0]));
        }
      }
    }
  }
  // Metres, centred on the footprint, standing on y = 0.
  let [x0, y0, z0, x1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    x0 = Math.min(x0, pos[i]);
    x1 = Math.max(x1, pos[i]);
    y0 = Math.min(y0, pos[i + 1]);
    z0 = Math.min(z0, pos[i + 2]);
    z1 = Math.max(z1, pos[i + 2]);
  }
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  let h = 0;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = (pos[i] - cx) * SCALE;
    pos[i + 1] = (pos[i + 1] - y0) * SCALE;
    pos[i + 2] = (pos[i + 2] - cz) * SCALE;
    h = Math.max(h, pos[i + 1]);
  }
  return { pos, uv, nrm, w: (x1 - x0) * SCALE, d: (z1 - z0) * SCALE, h, tris: pos.length / 9 };
}

const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene();
const sizes = [];
for (let i = 1; i <= 6; i++) {
  const m = parse(join(IN, `house${i}_baked.obj`));
  sizes.push([+m.w.toFixed(2), +m.d.toFixed(2), +m.h.toFixed(2)]);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(new Float32Array(m.pos)).setBuffer(buf))
    .setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(new Float32Array(m.nrm)).setBuffer(buf))
    .setAttribute("TEXCOORD_0", doc.createAccessor().setType("VEC2").setArray(new Float32Array(m.uv)).setBuffer(buf));
  const mesh = doc.createMesh(`house${i}`).addPrimitive(prim);
  scene.addChild(doc.createNode(`house${i}`).setMesh(mesh));
  console.log(`house${i}: ${m.w.toFixed(2)} × ${m.d.toFixed(2)} m, ${m.h.toFixed(2)} m tall, ${m.tris} triangles`);
}
await new NodeIO().write(join(OUT, "houses.glb"), doc);
// The three wall variants side by side (a | b | c): one texture, one draw per house shape; the shader picks the third.
for (const size of [512, 1024]) {
  const tiles = await Promise.all(["a", "b", "c"].map((k) => sharp(join(IN, `house_${k}_bake.png`)).resize(size, size).png().toBuffer()));
  await sharp({ create: { width: size * 3, height: size, channels: 3, background: "#808080" } })
    .composite(tiles.map((input, i) => ({ input, left: i * size, top: 0 })))
    .webp({ quality: 80 })
    .toFile(join(OUT, `atlas.${size}.webp`));
}
writeFileSync(join(OUT, "sizes.json"), JSON.stringify(sizes));
console.log("HOUSE_MODELS =", JSON.stringify(sizes));
