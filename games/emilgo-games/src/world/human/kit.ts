// The warrior's wearable kit: hair, masks and back weapons (src/shop/kit.ts lists them), each a small
// model baked by tools/operator/kit.ts into the operator's rest frame (op/kit/<id>.glb). Loaded the
// first time someone wears it (once for everyone), drawn as a skinned mesh on her head or chest bone.
import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, type Material, Matrix4, MeshLambertMaterial, MeshStandardMaterial, type Texture } from "three";

const FILES = import.meta.glob("./op/kit/*.glb", { query: "?url", import: "default" }) as Record<string, () => Promise<string>>;

export interface KitPart { geometry: BufferGeometry; map: Texture | null; color: number; vertexColors: boolean; roughness: number; metalness: number; alphaTest: number }

const cache = new Map<string, Promise<KitPart[] | null>>();

/** Does an item have a model (hair, mask, back weapon)? */
export function hasKitModel(id: string): boolean {
  return !!FILES[`./op/kit/${id}.glb`];
}

/** An item's parts, in the operator's rest frame (null: no such model, or it failed). */
export function loadKit(id: string): Promise<KitPart[] | null> {
  let p = cache.get(id);
  if (p) return p;
  const file = FILES[`./op/kit/${id}.glb`];
  p = !file
    ? Promise.resolve(null)
    : (async () => {
        const [{ GLTFLoader }, { MeshoptDecoder }, url] = await Promise.all([
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/libs/meshopt_decoder.module.js"),
          file(),
        ]);
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        // (the operator preview's host serves no binaries: there the file is base64 in JSON)
        const gltf = url.endsWith(".json")
          ? await loader.parseAsync(Uint8Array.from(atob((await (await fetch(url)).json()).b64), (c) => c.charCodeAt(0)).buffer, "")
          : await loader.loadAsync(url);
        gltf.scene.updateMatrixWorld(true);
        const parts: KitPart[] = [];
        gltf.scene.traverse((o) => {
          const m = o as import("three").Mesh;
          if (!m.isMesh) return;
          // de-quantize into plain floats in the rest frame (the node's matrix carries the quantization)
          const src = m.geometry, g = new BufferGeometry();
          const toFloat = (name: string, n: number, mat: Matrix4 | null, dir = false) => {
            const a = src.getAttribute(name);
            if (!a) return;
            const out = new Float32Array(a.count * n);
            for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = a.getComponent(i, c);
            const b = new BufferAttribute(out, n);
            if (mat) (dir ? b.transformDirection(mat) : b.applyMatrix4(mat));
            g.setAttribute(name, b);
          };
          toFloat("position", 3, m.matrixWorld);
          toFloat("normal", 3, new Matrix4().extractRotation(m.matrixWorld), true);
          toFloat("uv", 2, null);
          toFloat("color", 4, null);
          g.setIndex(src.getIndex());
          if (!g.getAttribute("normal")) g.computeVertexNormals();
          // all on one bone (the Human sets which)
          const n = g.getAttribute("position").count;
          g.setAttribute("skinIndex", new BufferAttribute(new Uint8Array(n * 4), 4));
          const w = new Uint8Array(n * 4);
          for (let i = 0; i < n; i++) w[i * 4] = 255;
          g.setAttribute("skinWeight", new BufferAttribute(w, 4, true));
          g.computeBoundingSphere();
          const mat = m.material as MeshStandardMaterial;
          // (an unlit model's photo texture: lit here, as everything on her is)
          parts.push({ geometry: g, map: mat.map ?? null, color: mat.color.getHex(), vertexColors: !!g.getAttribute("color"), roughness: mat.roughness ?? 0.7, metalness: mat.metalness ?? 0, alphaTest: mat.alphaTest || (mat.transparent ? 0.45 : 0) });
        });
        return parts;
      })().catch((e) => {
        console.warn(`kit ${id} unavailable`, e);
        return null;
      });
  cache.set(id, p);
  return p;
}

const moved = new WeakMap<BufferGeometry, Map<string, BufferGeometry>>();
/** A part's geometry moved by `shift` (another body than the warrior: op.ts kitShift), made once and kept. */
export function kitOn(g: BufferGeometry, shift: readonly [number, number, number]): BufferGeometry {
  if (!shift[0] && !shift[1] && !shift[2]) return g;
  const key = shift.map((x) => x.toFixed(4)).join(",");
  let byShift = moved.get(g);
  if (!byShift) moved.set(g, (byShift = new Map()));
  let out = byShift.get(key);
  if (!out) {
    out = g.clone().translate(shift[0], shift[1], shift[2]);
    // (its own skin indices: the Human points them at the bone)
    out.setAttribute("skinIndex", g.getAttribute("skinIndex").clone());
    byShift.set(key, out);
  }
  return out;
}

/** A part's material for a tier (Lambert on Low). */
export function kitMaterial(p: KitPart, tier: number): Material {
  // hair cards: cut out by their alpha, both faces drawn
  const o = { map: p.map, color: p.color, vertexColors: p.vertexColors, alphaTest: p.alphaTest, side: p.alphaTest > 0 ? DoubleSide : FrontSide };
  return tier === 0 ? new MeshLambertMaterial(o) : new MeshStandardMaterial({ ...o, roughness: p.roughness, metalness: p.metalness });
}

/** Which bone carries a slot's items. */
export const KIT_BONE = { hair: "head", face: "head", back: "chest" } as const;
