// v10: the African set (tools/assets/africa.mjs): trees, grass, rocks, mountains, houses, spiders, baked at four
// levels each (low, medium, high, max: fewer triangles and smaller KTX2 textures down the line, meshopt-packed).
// Which level a phone gets depends on its tier and the model's kind (the far, big things a level down: they're
// seen small). Fetched only when something needs it (assets nothing's near are never downloaded), once each.
//
// Each model comes back as its parts merged by material (one draw a material), standing on y = 0, centred,
// in metres (the bake normalised it: content/africaModels.ts has its size, which the server uses too).

import { BufferAttribute, type BufferGeometry, DoubleSide, type Material, Mesh, MeshLambertMaterial, type MeshStandardMaterial, type Texture } from "three";
import type { AfricaModel } from "../content/africaModels";
import { ktx2Loader, libJson } from "./ktx";
import { LIB_BASE } from "./library";

export type AfricaLevel = 0 | 1 | 2 | 3;
export interface AfricaPart {
  geometry: BufferGeometry;
  material: Material;
}
export interface AfricaMesh {
  id: string;
  level: AfricaLevel;
  parts: AfricaPart[];
  tris: number;
}

interface Manifest {
  models: Record<string, { cat: AfricaModel["cat"]; tiers: { file: string; kb: number; tris: number }[] }>;
}

/** The level for a model of this kind on this tier (0 Low, 1 Medium, 2 High, 3 Max), close up. */
export function africaLevel(cat: AfricaModel["cat"], tier: number, max: boolean): AfricaLevel {
  if (tier <= 0) return 0;
  if (tier === 1) return cat === "rock" || cat === "grass" ? 0 : 1;
  if (!max) return cat === "mountain" ? 1 : 2;
  return 3;
}

const cache = new Map<string, Promise<AfricaMesh | null>>();

/** The model `id` at `level` (the nearest level baked), or null: no library, no KTX2, a failed fetch. */
export function africaMesh(id: string, level: AfricaLevel, pbr: boolean): Promise<AfricaMesh | null> {
  const key = `${id}.${level}.${pbr ? 1 : 0}`;
  let p = cache.get(key);
  if (!p) {
    p = load(id, level, pbr);
    cache.set(key, p);
  }
  return p;
}

async function load(id: string, level: AfricaLevel, pbr: boolean): Promise<AfricaMesh | null> {
  const ktx = ktx2Loader();
  if (!ktx) return null;
  const man = (await libJson("africa/africa.json")) as Manifest | null;
  const e = man?.models?.[id];
  if (!e?.tiers?.length) return null;
  const t = e.tiers[Math.min(level, e.tiers.length - 1)];
  try {
    const [{ GLTFLoader }, { MeshoptDecoder }, { mergeGeometries }] = await Promise.all([
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/libs/meshopt_decoder.module.js"),
      import("three/examples/jsm/utils/BufferGeometryUtils.js"),
    ]);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.setKTX2Loader(ktx);
    const gltf = await loader.loadAsync(`${LIB_BASE}${t.file}`);
    gltf.scene.updateMatrixWorld(true);
    const byMat = new Map<Material, BufferGeometry[]>();
    gltf.scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
      g.morphAttributes = {};
      // Quantized attributes (int16 positions, int8 normals) to float, so the node's matrix bakes in cleanly.
      for (const k of Object.keys(g.attributes)) {
        const a = g.getAttribute(k);
        if (a.array instanceof Float32Array && !a.normalized && !(a as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) continue;
        const n = a.itemSize;
        const f = new Float32Array(a.count * n);
        for (let i = 0; i < a.count; i++) {
          f[i * n] = a.getX(i);
          if (n > 1) f[i * n + 1] = a.getY(i);
          if (n > 2) f[i * n + 2] = a.getZ(i);
        }
        g.setAttribute(k, new BufferAttribute(f, n));
      }
      if (!g.getAttribute("uv")) g.setAttribute("uv", new BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.getAttribute("normal")) g.computeVertexNormals();
      g.applyMatrix4(mesh.matrixWorld);
      const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      byMat.set(m, [...(byMat.get(m) ?? []), g]);
    });
    const parts: AfricaPart[] = [];
    let tris = 0;
    for (const [m, gs] of byMat) {
      const g = gs.length === 1 ? gs[0] : mergeGeometries(gs, false);
      if (!g) continue;
      g.computeBoundingSphere();
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      const mat = pbr ? m : lambert(m as MeshStandardMaterial);
      // v10 (row 17): leaves and fronds come blended and double-sided: three.js would draw each twice (back, then
      // front), re-checking its program both times, every frame. One pass is enough for alpha-cut foliage.
      if (mat.transparent && mat.side === DoubleSide) mat.forceSinglePass = true;
      parts.push({ geometry: g, material: mat });
    }
    return parts.length ? { id, level, parts, tris } : null;
  } catch {
    return null;
  }
}

/** Low: the same picture in Lambert (no PBR on the cheapest phones). */
function lambert(m: MeshStandardMaterial): Material {
  const l = new MeshLambertMaterial({ map: (m.map as Texture | null) ?? null, color: m.color, side: m.side, transparent: m.transparent, alphaTest: m.alphaTest });
  l.name = m.name;
  return l;
}

/** v10: an animated model whole (the spiders): its scene and clips, to clone (SkeletonUtils) per creature. */
export interface AfricaRig {
  scene: import("three").Group;
  clips: import("three").AnimationClip[];
}
const rigs = new Map<string, Promise<AfricaRig | null>>();

export function africaRig(id: string, level: AfricaLevel): Promise<AfricaRig | null> {
  const key = `${id}.${level}`;
  let p = rigs.get(key);
  if (!p) {
    p = (async () => {
      const ktx = ktx2Loader();
      if (!ktx) return null;
      const man = (await libJson("africa/africa.json")) as Manifest | null;
      const e = man?.models?.[id];
      if (!e?.tiers?.length) return null;
      const t = e.tiers[Math.min(level, e.tiers.length - 1)];
      try {
        const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import("three/examples/jsm/loaders/GLTFLoader.js"), import("three/examples/jsm/libs/meshopt_decoder.module.js")]);
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        loader.setKTX2Loader(ktx);
        const gltf = await loader.loadAsync(`${LIB_BASE}${t.file}`);
        return { scene: gltf.scene, clips: gltf.animations };
      } catch {
        return null;
      }
    })();
    rigs.set(key, p);
  }
  return p;
}
