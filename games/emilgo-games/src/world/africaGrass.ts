// v10 (row 12): the Africa world's grass from the three downloaded patches (the owner: "every model downloaded",
// nothing low-quality built in code), in place of grass.ts's drawn tufts there.
//
//   which      by biome where the ground is grass: forest and wet highland the green "grass" clumps, savanna the
//              "grassmix" (green and dry tufts together), the Sahel and the karoo the "drygrass" (long thin blades,
//              tinted straw); each patch tinted a little (lush to straw) so no two read alike
//   where      strewn at random through each 50 m cell (seeded by the cell: no grid), on the grass ground only,
//              where nothing stands, about half the ground covered, a hair into the terrain
//   when       a cell is made the first time the camera comes near it (one every third frame) and dropped far off;
//              the three models are fetched once, when the first cell wants them
//   the look   the shared wind (grass.ts WIND_GLSL) bends each vertex by its height in the patch, so gusts roll
//              across the ground; lit as the ground (normal up: no black backs); past 65% of the reach it sinks away
//   tiers      Low: none (as before). Medium: the low cut (drygrass the medium cut: its low smears), out to 40 m.
//              High/Max: the tier's cut, out to 50 m.
//
// The "grass" source carries a painted ground slab (one triangle after the cut): dropped by its material.

import { Color, DoubleSide, type Group, InstancedMesh, type Material, Matrix4, Quaternion, Vector3 } from "three";
import { africaLevel, africaMesh, type AfricaLevel, type AfricaMesh } from "../assets/africa";
import { AFRICA_MODELS } from "../content/africaModels";
import type { Space } from "../game/core/space";
import type { TierSpec } from "../graphics/tiers";
import { biomeAt } from "../maps/open/africa";
import { patchTint, WIND_GLSL, WIND_U } from "../maps/open/grass";
import type { OpenLayout } from "../maps/open/naija";
import { patchField } from "../maps/open/patches";

const CELL = 50;
const KINDS = ["grass", "grassmix", "drygrass"] as const;
type Kind = (typeof KINDS)[number];
/** Each kind's scale (the downloaded patches are 7.6 m, 4 × 2.6 m and 21.7 m across) and how many of a cell's tries stay. */
const KIND: Record<Kind, { s: [number, number]; per: number }> = {
  grass: { s: [0.55, 0.85], per: 70 },
  grassmix: { s: [0.8, 1.2], per: 95 },
  drygrass: { s: [0.75, 1.0], per: 22 },
};

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();

interface Cell {
  meshes: InstancedMesh[];
}

export class AfricaGrass {
  private readonly reach: number;
  private readonly n: number;
  private readonly made = new Map<number, Cell>();
  private readonly models = new Map<Kind, { mesh: AfricaMesh; mats: Material[]; h: number } | null>();
  private loading = false;
  private tick = 0;

  constructor(
    private readonly L: OpenLayout,
    private readonly space: Space,
    private readonly spec: TierSpec,
    private readonly time: { value: number },
    private readonly group: Group,
  ) {
    this.reach = spec.tier >= 2 ? 50 : 40;
    this.n = Math.ceil((L.half * 2) / CELL);
  }

  private load(): void {
    if (this.loading) return;
    this.loading = true;
    for (const k of KINDS) {
      const lvl = Math.max(k === "drygrass" ? 1 : 0, africaLevel("grass", this.spec.tier, this.spec.max)) as AfricaLevel;
      void africaMesh(k, lvl, this.spec.pbr).then((m) => {
        if (!m) return void this.models.set(k, null);
        const keep = m.parts.filter((p) => !/paint/i.test(p.material.name) && ((p.geometry.index?.count ?? p.geometry.attributes.position.count) > 6));
        const h = AFRICA_MODELS[k]?.size[1] ?? 1;
        const mesh = { ...m, parts: keep };
        this.models.set(k, { mesh, mats: keep.map((p) => this.sway(p.material, h)), h });
      });
    }
  }

  /** The model's own material, bent by the shared wind (by height in the patch), lit as the ground, sinking far off. */
  private sway(src: Material, h: number): Material {
    const m = src.clone();
    m.side = DoubleSide;
    const reach = this.reach;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      Object.assign(sh.uniforms, WIND_U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;" + WIND_GLSL).replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          mat4 mi = modelMatrix * instanceMatrix;
          vec3 org = (mi * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec3 wp = (mi * vec4(transformed, 1.0)).xyz;
          float far = 1.0 - smoothstep(${(reach * 0.65).toFixed(1)}, ${reach.toFixed(1)}, distance(org.xz, cameraPosition.xz));
          float tip = clamp(transformed.y / ${h.toFixed(3)}, 0.0, 1.0);
          tip *= tip;
          float ph = fract(sin(dot(floor(wp.xz * 1.7), vec2(12.99, 78.23))) * 43758.5) * 6.2832;
          vec2 own = vec2(cos(ph), sin(ph)) * sin(uTime * (1.1 + ph * 0.2) + ph) * 0.05;
          vec2 bend = (windBend(wp.xz, uTime) * 0.55 + own) * tip * ${Math.min(1.5, h / 0.6).toFixed(2)};
          vec2 ax = vec2(mi[0].x, mi[0].z);
          vec2 az = vec2(mi[2].x, mi[2].z);
          transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
          transformed.y *= far;
        }`,
      );
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
    };
    m.customProgramCacheKey = () => `af-grass:${src.uuid}:${reach}`;
    return m;
  }

  update(cam: Vector3): void {
    this.load();
    const { n } = this;
    const H = this.L.half;
    const ci = Math.floor((cam.x + H) / CELL);
    const cj = Math.floor((cam.z + H) / CELL);
    const r = Math.ceil(this.reach / CELL) + 1;
    if (this.tick++ % 3 === 0 && this.models.size === KINDS.length) {
      let best = -1;
      let bestD = this.reach + 10;
      for (let j = cj - r; j <= cj + r; j++) {
        for (let i = ci - r; i <= ci + r; i++) {
          if (i < 0 || j < 0 || i >= n || j >= n || this.made.has(j * n + i)) continue;
          const dx = Math.max(0, Math.abs(cam.x - (-H + (i + 0.5) * CELL)) - CELL / 2);
          const dz = Math.max(0, Math.abs(cam.z - (-H + (j + 0.5) * CELL)) - CELL / 2);
          const d = Math.hypot(dx, dz);
          if (d < bestD) {
            bestD = d;
            best = j * n + i;
          }
        }
      }
      if (best >= 0) this.made.set(best, this.make(best % n, Math.floor(best / n)));
    }
    for (const [k, cell] of this.made) {
      if (Math.abs((k % n) - ci) > r + 2 || Math.abs(Math.floor(k / n) - cj) > r + 2) {
        this.drop(cell);
        this.made.delete(k);
      }
    }
  }

  private drop(c: Cell): void {
    for (const m of c.meshes) {
      this.group.remove(m);
      m.dispose();
    }
  }

  private make(i: number, j: number): Cell {
    const { L, space } = this;
    const H = L.half;
    const x0 = -H + i * CELL;
    const z0 = -H + j * CELL;
    let s = ((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995) >>> 0 || 1;
    s = (s % 2147483646) + 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts: Record<Kind, number[]> = { grass: [], grassmix: [], drygrass: [] };
    // One try per kind's share: a point, its biome picks the kind; it stays if that kind's density says so.
    const tries = 110;
    for (let t = 0; t < tries; t++) {
      const x = x0 + rnd() * CELL;
      const z = z0 + rnd() * CELL;
      const a = rnd() * 6.2832;
      const u = rnd();
      const v = rnd();
      if (L.groundAt(x, z) !== "grass") continue;
      const y = L.terrain?.at(x, z) ?? 0;
      const b = biomeAt(x, z, y);
      const lush = patchField(x, z, 60, 41);
      const dry = b === "sahel" || b === "karoo" || b === "desert";
      const k: Kind = dry ? "drygrass" : b === "forest" || (b === "highland" && lush > 0.5) || lush > 0.62 ? "grass" : "grassmix";
      if (u * tries > KIND[k].per) continue;
      if (space.topNear(x, z, 1.2) > 0.05) continue;
      const sc = KIND[k].s[0] + (KIND[k].s[1] - KIND[k].s[0]) * v;
      pts[k].push(x, y - 0.04, z, a, sc, dry ? lush * 0.25 : lush, rnd());
    }
    const meshes: InstancedMesh[] = [];
    for (const k of KINDS) {
      const P = pts[k];
      const c = P.length / 7;
      const mod = this.models.get(k);
      if (!c || !mod) continue;
      let first: InstancedMesh | null = null;
      for (let pi = 0; pi < mod.mesh.parts.length; pi++) {
        const im = new InstancedMesh(mod.mesh.parts[pi].geometry, mod.mats[pi], c);
        if (!first) {
          for (let q = 0; q < c; q++) {
            const o = q * 7;
            _q.setFromAxisAngle(_up, P[o + 3]);
            im.setMatrixAt(q, _m.compose(_p.set(P[o], P[o + 1], P[o + 2]), _q, _s.set(P[o + 4], P[o + 4] * (0.85 + P[o + 6] * 0.3), P[o + 4])));
            im.setColorAt(q, patchTint(P[o + 5], P[o + 6], _c));
          }
          first = im;
        } else {
          // The other parts draw the same instances (one buffer).
          im.instanceMatrix = first.instanceMatrix;
          im.instanceColor = first.instanceColor;
        }
        im.computeBoundingSphere();
        im.receiveShadow = this.spec.shadows;
        im.matrixAutoUpdate = false;
        im.updateMatrixWorld(true);
        this.group.add(im);
        meshes.push(im);
      }
    }
    return { meshes };
  }

  dispose(): void {
    for (const c of this.made.values()) this.drop(c);
    this.made.clear();
    for (const m of this.models.values()) for (const mat of m?.mats ?? []) mat.dispose();
  }
}
