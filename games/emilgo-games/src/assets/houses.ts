// v9: the Family House Collection's six houses (tools/assets/houses.mjs → the site's /lib/houses/), for the open
// worlds' "house" prefab (build.ts draws them instanced per cell; prefabs.ts HOUSE_MODELS gives the walls). One
// glTF (the six shapes, about 4,000 triangles in all) and one texture (the three wall finishes side by side: the
// shader picks one per house). Offline or failing: null, and the game draws its own houses as before.

import { SRGBColorSpace, TextureLoader, type BufferGeometry, type Mesh, type Texture } from "three";

import type { Tier } from "../graphics/tiers";
import { LIB_BASE } from "./library";

export interface HouseSet {
  /** house1 … house6, standing on y = 0, centred on their footprints, front door to +z. */
  geos: BufferGeometry[];
  /** The three finishes side by side (u: 0–⅓ a, ⅓–⅔ b, ⅔–1 c). */
  map: Texture;
}

let cache: Promise<HouseSet | null> | null = null;
let fenceCache: Promise<Texture | null> | null = null;

/** v9 (B8): the chain-link panel (Poly Haven's kit, baked: tools/assets/facades.mjs): 1.91 × 2.37 m, see-through. */
export function loadFence(): Promise<Texture | null> {
  fenceCache ??= new TextureLoader()
    .loadAsync(`${LIB_BASE}tex/chainFence.webp`)
    .then((t) => {
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    })
    .catch(() => null);
  return fenceCache;
}

export function loadHouses(tier: Tier): Promise<HouseSet | null> {
  cache ??= (async () => {
    try {
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const [gltf, map] = await Promise.all([
        new GLTFLoader().loadAsync(`${LIB_BASE}houses/houses.glb`),
        new TextureLoader().loadAsync(`${LIB_BASE}houses/atlas.${tier >= 2 ? 1024 : 512}.webp`),
      ]);
      const geos: BufferGeometry[] = [];
      for (let i = 1; i <= 6; i++) {
        const node = gltf.scene.getObjectByName(`house${i}`) as Mesh | undefined;
        const mesh = (node && (node as Mesh).isMesh ? node : node?.children.find((c) => (c as Mesh).isMesh)) as Mesh | undefined;
        if (!mesh) return null;
        const g = mesh.geometry;
        g.computeBoundingSphere();
        geos.push(g);
      }
      map.colorSpace = SRGBColorSpace;
      // glTF's uv origin (the tool wrote them that way).
      map.flipY = false;
      map.anisotropy = 4;
      return { geos, map };
    } catch {
      return null;
    }
  })();
  return cache;
}
