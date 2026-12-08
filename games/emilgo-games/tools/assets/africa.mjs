// Dev only (v10): bake the owner's chosen Sketchfab models (downloaded to tools/assets/in/sf/<uid>/, git-ignored)
// into the game's African set: four tiers each (Low, Medium, High, Max), each at its real size, meshopt-compressed,
// textures in KTX2 (the owner: Low compressed hard, Medium lighter, High and Max keeping the detail):
//
//   tier     triangles      textures
//   low      the cut's      512 px, ETC1S at quality 96, colour only
//   medium   the cut's      1024 px, ETC1S at quality 200, colour only
//   high     the cut's      2048 px, UASTC, colour + normal
//   max      the cut's      2048 px, UASTC, every map kept
//
// Writes assets-site/lib/africa/<id>.<tier>.glb and africa.json (files, sizes), and src/content/africaModels.ts
// (what the server needs too: each model's size, its trunk or walls, and the big rocks' height grids, stamped
// into the terrain so the ground you walk on is the rock you see).
//
//   node tools/assets/africa.mjs [id …]

import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, flatten, join as joinMeshes, meshopt, metalRough, prune, resample, simplify, weld } from "@gltf-transform/functions";
import { encodeToKTX2 } from "ktx2-encoder";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { sloppy, thin, tris } from "./cut.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const IN = join(HERE, "in", "sf");
const OUT = join(ROOT, "assets-site", "lib", "africa");
const TIERS = ["low", "medium", "high", "max"];

/** Per category: triangles per tier, texture sizes per tier, what is kept whole. */
const CAT = {
  tree: { tris: [2000, 6000, 15000, 30000], tex: [512, 1024, 2048, 2048] },
  grass: { tris: [400, 1000, 2500, 5000], tex: [256, 512, 1024, 1024], pack: true },
  rock: { tris: [800, 2000, 6000, 12000], tex: [512, 1024, 2048, 2048], pack: true },
  cliff: { tris: [1500, 4000, 10000, 20000], tex: [512, 1024, 2048, 2048], hm: true },
  mountain: { tris: [3000, 8000, 20000, 40000], tex: [512, 1024, 2048, 2048], hm: true },
  arch: { tris: [1500, 4000, 6920, 6920], tex: [512, 1024, 2048, 2048] },
  building: { tris: [1500, 4000, 8000, 15000], tex: [512, 1024, 2048, 2048] },
  spider: { tris: [1500, 4000, 9000, 18000], tex: [512, 1024, 2048, 2048], anim: true },
};

/**
 * The set: id, Sketchfab uid, category, real size (h: height m; w: widest side m), parts to drop, credit.
 * Sizes: an umbrella acacia 6–9 m, a baobab 11–13 m, date palms 10 m, the spiders as the owner set them (leg span).
 */
export const MODELS = [
  ["acacia1", "bb14c2bb679b4d0bb1c578a27e2ddabf", "tree", { h: 7 }],
  ["acacia5", "6ebb011b88ce43e6b7f8b21ac3a6af96", "tree", { h: 6 }],
  ["acacia7", "8ecbf19fc881403c8183cfe3892371ea", "tree", { h: 8 }],
  ["acacia8", "1290bc3b4b104996874a1667765778a1", "tree", { h: 9 }],
  ["baobab1", "4c215a46c9a84db1a73e9331522a6462", "tree", { h: 13 }],
  ["baobab2", "3a5e785df05e4b4f88954887e62b6bd2", "tree", { h: 11 }],
  ["datepalm", "622ffb9dc2904166a1b6f58de6cee854", "tree", { h: 10 }],
  ["candelabra", "0ecb4a905ebb438fa989edae8de9c5dc", "tree", { h: 7 }],
  ["palm2", "d05c8ffb6ec64a7184c4b673e21f7224", "tree", { h: 10 }],
  ["palm5", "e8c0ea53410947b0b7f20d33702f4098", "tree", { h: 8 }],
  ["palm8", "20f8a8d5054b4191afb7cf3270dbd586", "tree", { h: 11 }],
  ["pine", "e52769d653cd4e52a4acff3041961e65", "tree", { h: 10 }],
  ["grassrock", "810950dc457a42679e40a75d5585d6fc", "grass", { h: 1.2 }],
  ["grass", "be22ffc1c57249598b7905abde5b5c6a", "grass", { h: 0.8 }],
  ["drygrass", "43f57bef322c4f4597428d290b498764", "grass", { h: 0.9 }],
  ["grassmix", "dc879e2f461549eb8f0e3b862cc5f086", "grass", { h: 0.6 }],
  ["rocks", "c2208f5ccc004f1681d27de67fe75799", "rock", { h: 2.5 }],
  ["boulders", "d1f2ce6f71aa4c19adbdc541cc888194", "cliff", { w: 40 }],
  ["cliff", "082da1166a814c6e9c9e6c1b38159e4e", "cliff", { h: 25 }],
  ["arch", "4db2b936751a4aa89af6b2afeca05248", "arch", { h: 30 }],
  ["kibo", "9fa3c56fd32746bcb0e06cd2c4229ca0", "mountain", { w: 360 }],
  ["inselberg", "6d15587128a5451d9e29d6b50061045e", "mountain", { w: 120 }],
  ["peak", "46be1ec6b7694b35a59e2e534a34f3f7", "mountain", { w: 200, drop: "skybox" }],
  ["massif", "d8c7c59079c649bfb96ab31afa919378", "mountain", { w: 320 }],
  // v11 (row 14, the owner: "I pick the HM2 and HM3 (huts)"): HM6 (039b8d79…, an open stick barn) replaced.
  ["hut", "f1bfdb0889564acd837bc95e8472c70b", "building", { h: 4.2 }],
  ["hut2", "bbd820f6e49041b490eb08ac97abfda8", "building", { h: 4.4 }],
  // HMM1 is a pack of twelve houses stood on shelves (grey and tan): the four tan ones, each its own model.
  ["mudA", "bd4917fa72c84e41aa1e5299871f1b2e", "building", { h: 5.2, keep: "^Desert House_001" }],
  ["mudB", "bd4917fa72c84e41aa1e5299871f1b2e", "building", { h: 5.2, keep: "^Desert House_006" }],
  ["mudC", "bd4917fa72c84e41aa1e5299871f1b2e", "building", { h: 4.6, keep: "^Desert House_002" }],
  ["mudD", "bd4917fa72c84e41aa1e5299871f1b2e", "building", { h: 3.4, keep: "^Desert House_003" }],
  ["oldmud", "ddea3946a47c40909ddca11ad8925a7b", "building", { h: 4.5 }],
  ["brood", "10bb4cf49d304d64afd2b829666f6caf", "spider", { w: 2.2 }],
  ["spider", "6392e4cfb64d407182fdad2cea9e0abe", "spider", { w: 1.4 }],
  ["runner", "08013f2480d949a18642507cf6d96693", "spider", { w: 1.2 }],
  // v11 (row 15, the owner: "egg sac model"): the nests' egg sacs, "Monster eggs" by xrooshka (CC-BY 4.0), its
  // ground plane dropped (the webs kept: they anchor it).
  ["eggs", "c8e4117714eb423cb5e4e4ab796470cf", "rock", { w: 1.8, drop: "pPlane1" }],
  // v11 (row 12, the owner: "mythic gun models"): the Mythic pistol, "Drakefire Pistol" by Teliri (CC-BY 4.0); its
  // barrel lies along the model's y (gunsView.ts turns it into the guns' frame).
  ["drakefire", "bee02e85f22d4eaaa3c0144f11204843", "rock", { w: 0.26 }],
  // v11 (row 5, the owner: "chest model"): the treasure chests, "Old wooden chest" by Yury Misiyuk (CC-BY 4.0), the
  // size of the drawn one (treasure.ts CHEST); split at its lid's seam where it's used (the lid swings).
  ["chest", "45f93c78e5174036801bfb535c139ac7", "rock", { w: 0.8 }],
  // v11 (row 13) / B21: Treasure Hunt's upload machine, "Sci-fi Terminal" by Tronin Dmitry (CC-BY 4.0), a console
  // a person's height; and (row 12) the Mythic rifle, "Sci Fi Assault rifle laser blaster" by Artem Goyko (CC-BY 4.0),
  // its barrel along the model's z.
  ["terminal", "78ac9439b01c45eebf0df2c5d16b04bf", "rock", { h: 1.5 }],
  ["mythicrifle", "f730872e1ee843e9a3934e9e3f6719c0", "rock", { w: 0.9 }],
];

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const decode = async (buf) => {
  const r = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: r.info.width, height: r.info.height, data: new Uint8Array(r.data) };
};

function srcOf(uid) {
  const d = join(IN, uid);
  if (existsSync(join(d, "src.glb"))) return join(d, "src.glb");
  const f = execSync(`find "${join(d, "src")}" -name "*.gltf" | head -1`).toString().trim();
  if (!f) throw new Error(`no source for ${uid}`);
  return f;
}

/** Scale and centre the whole scene: a root node over everything (animations keep their own nodes). */
function normalise(doc, size) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  const w = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
  const h = b.max[1] - b.min[1];
  const s = size.h ? size.h / h : size.w / w;
  const root = doc.createNode("africaRoot").setScale([s, s, s]);
  root.setTranslation([-s * (b.min[0] + b.max[0]) / 2, -s * b.min[1], -s * (b.min[2] + b.max[2]) / 2]);
  for (const n of scene.listChildren()) {
    scene.removeChild(n);
    root.addChild(n);
  }
  scene.addChild(root);
  return [(b.max[0] - b.min[0]) * s, h * s, (b.max[2] - b.min[2]) * s];
}

/** The top surface, seen from above, every `res` metres: the highest point in each cell (0 where there's nothing). */
function heightGrid(doc, res) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  const nx = Math.max(2, Math.ceil((b.max[0] - b.min[0]) / res) + 1);
  const nz = Math.max(2, Math.ceil((b.max[2] - b.min[2]) / res) + 1);
  const g = new Float32Array(nx * nz);
  const v = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const world = (node, m) => node.getWorldMatrix?.() ?? m;
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const M = world(node);
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute("POSITION");
      const idx = p.getIndices();
      if (!pos) continue;
      const n = idx ? idx.getCount() : pos.getCount();
      const e = [0, 0, 0];
      for (let t = 0; t + 2 < n; t += 3) {
        for (let k = 0; k < 3; k++) {
          pos.getElement(idx ? idx.getScalar(t + k) : t + k, e);
          v[k][0] = M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12];
          v[k][1] = M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13];
          v[k][2] = M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14];
        }
        // Rasterise the triangle into the cells it covers (barycentric height).
        const x0 = Math.min(v[0][0], v[1][0], v[2][0]), x1 = Math.max(v[0][0], v[1][0], v[2][0]);
        const z0 = Math.min(v[0][2], v[1][2], v[2][2]), z1 = Math.max(v[0][2], v[1][2], v[2][2]);
        const q0 = Math.max(0, Math.floor((x0 - b.min[0]) / res)), q1 = Math.min(nx - 1, Math.ceil((x1 - b.min[0]) / res));
        const r0 = Math.max(0, Math.floor((z0 - b.min[2]) / res)), r1 = Math.min(nz - 1, Math.ceil((z1 - b.min[2]) / res));
        const d = (v[1][2] - v[2][2]) * (v[0][0] - v[2][0]) + (v[2][0] - v[1][0]) * (v[0][2] - v[2][2]);
        for (let r = r0; r <= r1; r++)
          for (let q = q0; q <= q1; q++) {
            const x = b.min[0] + q * res, z = b.min[2] + r * res;
            let y;
            if (Math.abs(d) < 1e-9) y = Math.max(v[0][1], v[1][1], v[2][1]);
            else {
              const a = ((v[1][2] - v[2][2]) * (x - v[2][0]) + (v[2][0] - v[1][0]) * (z - v[2][2])) / d;
              const bb = ((v[2][2] - v[0][2]) * (x - v[2][0]) + (v[0][0] - v[2][0]) * (z - v[2][2])) / d;
              const c = 1 - a - bb;
              if (a < -0.05 || bb < -0.05 || c < -0.05) continue;
              y = a * v[0][1] + bb * v[1][1] + c * v[2][1];
            }
            if (y > g[r * nx + q]) g[r * nx + q] = y;
          }
      }
    }
  });
  let top = 0;
  for (const y of g) top = Math.max(top, y);
  const q = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) q[i] = Math.round((g[i] / Math.max(1e-6, top)) * 255);
  return { nx, nz, res, top: Math.round(top * 100) / 100, x0: Math.round(b.min[0] * 100) / 100, z0: Math.round(b.min[2] * 100) / 100, data: Buffer.from(q).toString("base64") };
}

/** Where the trunk (or trunks) stand: the spread of the vertices in the lowest metre, as a circle. */
function trunkOf(doc) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const e = [0, 0, 0];
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute("POSITION");
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, e);
        const y = M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13];
        if (y > 1.0) continue;
        const x = M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12];
        const z = M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
    }
  });
  if (!isFinite(x0)) return { x: 0, z: 0, r: 0.3 };
  const r = Math.max(0.2, Math.min(1.6, Math.max(x1 - x0, z1 - z0) / 2));
  return { x: Math.round(((x0 + x1) / 2) * 100) / 100, z: Math.round(((z0 + z1) / 2) * 100) / 100, r: Math.round(r * 100) / 100 };
}

/** Textures for a tier: resized, KTX2 (ETC1S or UASTC), the maps a tier doesn't use dropped. */
async function textures(doc, k, size) {
  const keep = k >= 3 ? "all" : k === 2 ? "normal" : "colour";
  for (const m of doc.getRoot().listMaterials()) {
    if (keep === "colour") {
      m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null);
      m.setMetallicFactor(0).setRoughnessFactor(0.9);
    } else if (keep === "normal") m.setMetallicRoughnessTexture(null).setOcclusionTexture(null);
  }
  await doc.transform(prune());
  const used = new Map();
  for (const m of doc.getRoot().listMaterials()) {
    if (m.getNormalTexture()) used.set(m.getNormalTexture(), "n");
    for (const t of [m.getBaseColorTexture(), m.getEmissiveTexture()]) if (t && !used.has(t)) used.set(t, "a");
    for (const t of [m.getMetallicRoughnessTexture(), m.getOcclusionTexture()]) if (t && !used.has(t)) used.set(t, "l");
  }
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage();
    if (!img) continue;
    const kind = used.get(t) ?? "a";
    const px = kind === "a" ? size : size / 2;
    const png = await sharp(Buffer.from(img)).resize(px, px, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
    const uastc = k >= 2;
    const ktx = await encodeToKTX2(new Uint8Array(png), {
      isUASTC: uastc,
      ...(uastc ? { uastcLDRQualityLevel: k === 3 ? 3 : 2, enableRDO: k === 2, rdoQualityLevel: 1.5 } : { qualityLevel: k === 0 ? 96 : 200, compressionLevel: 2 }),
      generateMipmap: true,
      isNormalMap: kind === "n",
      isSetKTX2SRGBTransferFunc: kind === "a",
      isKTX2File: true,
      imageDecoder: decode,
    });
    t.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2").setURI("");
  }
  if (doc.getRoot().listTextures().length) doc.createExtension(KHRTextureBasisu).setRequired(true);
}

const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const manifestFile = join(OUT, "africa.json");
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : { models: {} };

for (const [id, uid, cat, size] of MODELS) {
  if (only.length && !only.includes(id)) continue;
  const C = CAT[cat];
  const src = srcOf(uid);
  const entry = { cat, tiers: [] };
  for (let k = 0; k < 4; k++) {
    const t0 = Date.now();
    const doc = await io.read(src);
    if (size.drop) for (const n of doc.getRoot().listNodes()) if (new RegExp(size.drop, "i").test(n.getName())) n.dispose();
    // One piece of a pack: every other mesh node goes.
    if (size.keep) for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !new RegExp(size.keep).test(n.getName())) n.dispose();
    for (const c of doc.getRoot().listCameras()) c.dispose();
    // Whole (animated, or a pack of separate pieces) or merged into as few draws as its materials allow.
    // Old spec-gloss materials (three.js no longer reads them: they'd come out white) to metal-rough first.
    await doc.transform(metalRough());
    if (C.anim) await doc.transform(dedup(), weld(), prune());
    else if (C.pack) await doc.transform(dedup(), weld(), prune(), resample());
    else await doc.transform(dedup(), flatten(), joinMeshes({ keepNamed: false }), weld(), prune(), resample());
    if (k === 0) entry.srcTris = tris(doc);
    const ratio = Math.min(1, C.tris[k] / entry.srcTris);
    // Buildings and rocks keep their texture seams (simplified across them, the low levels came out smeared).
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: [0.03, 0.015, 0.008, 0.004][k], lockBorder: cat === "building" || cat === "rock" }));
    if (!C.anim) {
      thin(doc, C.tris[k]);
      sloppy(doc, C.tris[k]);
    }
    await doc.transform(prune());
    const dims = normalise(doc, size);
    if (k === 2) {
      entry.size = dims.map((v) => Math.round(v * 100) / 100);
      if (cat === "tree") entry.trunk = trunkOf(doc);
      if (C.hm) entry.hm = heightGrid(doc, 2);
    }
    await textures(doc, k, C.tex[k]);
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "high" }));
    const file = `${id}.${TIERS[k]}.glb`;
    await io.write(join(OUT, file), doc);
    const kb = Math.round(statSync(join(OUT, file)).size / 1024);
    entry.tiers.push({ file: `africa/${file}`, kb, tris: tris(doc) });
    console.log(`${id} ${TIERS[k]}: ${tris(doc)} tris, ${kb} KB (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  manifest.models[id] = entry;
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
}

// What the server and the phones both need: sizes, trunks, height grids (no file fetched to referee a match).
const lines = Object.entries(manifest.models).map(([id, e]) => `  ${JSON.stringify(id)}: ${JSON.stringify({ cat: e.cat, size: e.size, ...(e.trunk ? { trunk: e.trunk } : {}), ...(e.hm ? { hm: e.hm } : {}) })},`);
writeFileSync(
  join(ROOT, "src", "content", "africaModels.ts"),
  `// Generated by tools/assets/africa.mjs: do not edit. The v10 African set's sizes (metres, standing on y = 0, centred),
// the trees' trunks, the big rocks' height grids (res m a cell, heights × top / 255, base64). Shared by the server.

export interface AfricaModel {
  cat: "tree" | "grass" | "rock" | "cliff" | "mountain" | "arch" | "building" | "spider";
  size: [number, number, number];
  trunk?: { x: number; z: number; r: number };
  hm?: { nx: number; nz: number; res: number; top: number; x0: number; z0: number; data: string };
}

export const AFRICA_MODELS: Record<string, AfricaModel> = {
${lines.join("\n")}
};
`,
);
console.log("done", Object.keys(manifest.models).length, "models");
