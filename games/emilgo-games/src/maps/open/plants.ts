// v9.2 (the owner: "select all the light assets and mix them in the game placing them scattered in random
// places, like g2, g12 and g7 will be more and scattered all over the place and the rest, like g4, g6 and g11,
// will be placed near houses, roads and other places ... make sure all grasses do not affect performance"):
// Poly Haven's scanned plants (CC0, the asset pipeline's LODs) among the blades of grass.ts.
//
//   everywhere      medium grass (G2), wild grass in flower (G7), a leafy shrub (G12): strewn over the grass
//                   ground, a share in little groups
//   by the edges    a rosette weed (G4), dandelions (G6), ferns (G11): along road verges and round the feet of
//                   buildings and walls, where real weeds grow
//
// Like the grass: made per 25 m cell as the camera comes near (one cell every few frames), dropped far off; one
// instanced draw per plant shape per cell (two variants of each scan on High, one on Medium); each plant sways on
// its own and shrinks away toward the edge of its reach. High: within 30 m, a plant per 22 m² plus the edges';
// Medium: within 20 m, sparser, a lighter LOD. Low: none. Without the model library (offline) there are no plants.

import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Group, type Material } from "three";

import { modelFor } from "../../assets/cdn";
import type { Space } from "../../game/core/space";
import type { TierSpec } from "../../graphics/tiers";
import { inPond, type OpenLayout } from "./naija";
import { patchField } from "./patches";
import { WIND_GLSL } from "./grass";

const CELL = 25;

interface Kind {
  id: string;
  use: string;
  /** How often, against the others of its group. */
  w: number;
  /** Size range (× the scan's real size: scaled up toward a tropical verge's weeds). */
  s: [number, number];
  /** Always this light at least (a heavy scan: its far LOD everywhere). */
  lod?: 2;
}

const WIDE: readonly Kind[] = [
  { id: "grass_medium_02", use: "plant", w: 5, s: [1.3, 2.0] },
  { id: "flower_heliophila", use: "plant", w: 2, s: [1.1, 1.6], lod: 2 },
  { id: "shrub_03", use: "prop", w: 2, s: [1.2, 2.0] },
];
const EDGE: readonly Kind[] = [
  { id: "weed_plant_02", use: "prop", w: 3, s: [1.6, 2.4] },
  { id: "dandelion_01", use: "plant", w: 2, s: [1.2, 1.7], lod: 2 },
  { id: "fern_02", use: "prop", w: 2, s: [1.0, 1.5] },
];
const HARD = new Set(["asphalt", "laterite", "paving"]);

/** A plant shape ready to draw: its geometry (standing on y = 0) and its own swaying material. */
interface Shape {
  geo: BufferGeometry;
  mat: Material;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);

/** The scan's material, made to sway: the higher up the plant, the more; each plant its own way and pace. */
function swaying(base: Material, height: number, time: { value: number }, reach: number): Material {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.uniforms.uH = { value: Math.max(0.05, height) };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uH;" + WIND_GLSL).replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        // Far off, the plant shrinks into the ground (no popping at the edge of the reach).
        transformed *= 1.0 - smoothstep(${(reach * 0.7).toFixed(1)}, ${reach.toFixed(1)}, distance(org.xz, cameraPosition.xz));
        float tip = clamp(position.y / uH, 0.0, 1.0);
        tip *= tip;
        float ph = fract(sin(dot(org.xz, vec2(12.99, 78.23))) * 43758.5) * 6.2832;
        vec2 own = vec2(cos(ph * 1.3), sin(ph * 1.3));
        float sway = sin(uTime * (0.8 + fract(ph) * 1.2) + ph) * 0.7 + sin(uTime * 2.3 + ph * 2.1) * 0.3;
        vec2 bend = (windBend(org.xz, uTime) * 0.25 + own * sway * 0.05) * tip * uH * 2.0;
        mat4 mi = modelMatrix * instanceMatrix;
        vec2 ax = vec2(mi[0].x, mi[0].z);
        vec2 az = vec2(mi[2].x, mi[2].z);
        transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
      }`,
    );
  };
  m.customProgramCacheKey = () => `plant-sway:${reach}`;
  return m;
}

function pick(list: readonly Kind[], r: number): number {
  const total = list.reduce((a, k) => a + k.w, 0);
  let x = r * total;
  for (let i = 0; i < list.length; i++) {
    x -= list[i].w;
    if (x <= 0) return i;
  }
  return list.length - 1;
}

export class PlantField {
  private readonly reach: number;
  /** Square metres per plant: everywhere, and per edge test. */
  private readonly wideArea: number;
  private readonly edgeArea: number;
  private readonly n: number;
  private wide: Shape[][] | null = null;
  private edge: Shape[][] | null = null;
  private readonly made = new Map<number, InstancedMesh[]>();
  private tick = 0;
  private dead = false;

  constructor(
    private readonly L: OpenLayout,
    private readonly space: Space,
    spec: TierSpec,
    private readonly time: { value: number },
    private readonly group: Group,
  ) {
    const high = spec.tier >= 2;
    this.reach = high ? 30 : 20;
    this.wideArea = high ? 22 : 40;
    this.edgeArea = high ? 8 : 16;
    this.n = Math.ceil((L.half * 2) / CELL);
    void this.load(high ? 1 : 2, high ? 2 : 1, spec);
  }

  /** Each plant's shapes (at most `variants` of a scan's set: fewer draws), its material made to sway. */
  private async load(lod: 1 | 2, variants: number, spec: TierSpec): Promise<void> {
    const shapes = async (list: readonly Kind[]) =>
      Promise.all(
        list.map(async (k) => {
          const m = await modelFor(k.use, k.lod ?? lod, spec.tier, k.id);
          if (!m) return [];
          const parts = (m.parts.length ? m.parts : [m.geometry]).slice(0, variants);
          return parts.map((geo) => {
            geo.computeBoundingBox();
            const h = geo.boundingBox!.max.y - geo.boundingBox!.min.y;
            return { geo, mat: swaying(m.material, h, this.time, this.reach) };
          });
        }),
      );
    const [w, e] = await Promise.all([shapes(WIDE), shapes(EDGE)]);
    if (this.dead) return;
    this.wide = w;
    this.edge = e;
  }

  update(cam: Vector3): void {
    if (!this.wide || !this.edge) return;
    const { n } = this;
    const H = this.L.half;
    const ci = Math.floor((cam.x + H) / CELL);
    const cj = Math.floor((cam.z + H) / CELL);
    const r = Math.ceil(this.reach / CELL) + 1;
    if (this.tick++ % 4 === 1) {
      let best = -1;
      let bestD = this.reach + 5;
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
    for (const [k, ms] of this.made) {
      const i = k % n;
      const j = Math.floor(k / n);
      if (Math.abs(i - ci) <= r + 1 && Math.abs(j - cj) <= r + 1) continue;
      for (const m of ms) {
        this.group.remove(m);
        m.dispose();
      }
      this.made.delete(k);
    }
  }

  /** Can a plant stand here (soft ground, nothing on it, not in water)? */
  private free(x: number, z: number): boolean {
    const g = this.L.groundAt(x, z);
    if (g !== "grass" && g !== "earth") return false;
    if (inPond(this.L.ponds, x, z, -1)) return false;
    return this.space.topNear(x, z, 0.4) <= 0.05;
  }

  /** By a road's edge, or at the foot of a building or a wall. */
  private byEdge(x: number, z: number): boolean {
    const { L } = this;
    for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) if (HARD.has(L.groundAt(x + dx, z + dz))) return true;
    return this.space.topNear(x, z, 3.5) > 1;
  }

  private make(i: number, j: number): InstancedMesh[] {
    const H = this.L.half;
    const x0 = -H + i * CELL;
    const z0 = -H + j * CELL;
    let s = (((i * 83492791) ^ (j * 2971215073)) >>> 0) % 2147483646 || 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // Per shape: x, z, size, turn.
    const at = new Map<Shape, number[]>();
    const put = (shapes: Shape[][], list: readonly Kind[], x: number, z: number, kind: number) => {
      const set = shapes[kind];
      if (!set?.length) return;
      const sh = set[Math.floor(rnd() * set.length)];
      const [a, b] = list[kind].s;
      const arr = at.get(sh) ?? [];
      arr.push(x, z, a + rnd() * (b - a), rnd() * 6.2832);
      at.set(sh, arr);
    };
    // Everywhere: strewn, a third in little groups of the same plant; more where the ground is lush.
    const nw = Math.round((CELL * CELL) / this.wideArea);
    for (let q = 0; q < nw; q++) {
      const x = x0 + rnd() * CELL;
      const z = z0 + rnd() * CELL;
      if (patchField(x, z, 60, 41) < 0.3 && rnd() < 0.5) continue;
      const kind = pick(WIDE, rnd());
      const group = rnd() < 0.33 ? 2 + Math.floor(rnd() * 3) : 1;
      for (let g = 0; g < group; g++) {
        const gx = x + (g ? (rnd() - 0.5) * 2.2 : 0);
        const gz = z + (g ? (rnd() - 0.5) * 2.2 : 0);
        if (gx < x0 || gz < z0 || gx >= x0 + CELL || gz >= z0 + CELL || !this.free(gx, gz)) continue;
        put(this.wide!, WIDE, gx, gz, kind);
      }
    }
    // By the edges: tried all over, kept only by roads, buildings and walls.
    const ne = Math.round((CELL * CELL) / this.edgeArea);
    for (let q = 0; q < ne; q++) {
      const x = x0 + rnd() * CELL;
      const z = z0 + rnd() * CELL;
      const kind = pick(EDGE, rnd());
      if (!this.free(x, z) || !this.byEdge(x, z)) continue;
      put(this.edge!, EDGE, x, z, kind);
    }
    const out: InstancedMesh[] = [];
    for (const [sh, P] of at) {
      const c = P.length / 4;
      const im = new InstancedMesh(sh.geo, sh.mat, c);
      for (let k = 0; k < c; k++) {
        const o = k * 4;
        _q.setFromAxisAngle(_up, P[o + 3]);
        // v9 (row 17): on the ground where it is (the hills).
        im.setMatrixAt(k, _m.compose(_p.set(P[o], (this.L.terrain?.at(P[o], P[o + 1]) ?? 0.05) - 0.05, P[o + 1]), _q, _s.setScalar(P[o + 2])));
      }
      im.computeBoundingSphere();
      im.receiveShadow = true;
      im.updateMatrixWorld(true);
      this.group.add(im);
      out.push(im);
    }
    return out;
  }

  dispose(): void {
    this.dead = true;
    for (const ms of this.made.values()) for (const m of ms) this.group.remove(m);
    this.made.clear();
    for (const list of [this.wide, this.edge]) for (const set of list ?? []) for (const sh of set) sh.mat.dispose();
  }
}
