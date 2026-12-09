// Grass, close to (v6 max, 3.3/3.4: "the mangrove's stones, river and grass", the v4 forest's meadow): patches of
// single blades of geometry round the camera, on the grass ground.
//
//   where     the grass ground only (the layout's groundAt), where nothing stands (space.topNear), not in
//             standing water; the forest's floor thicker, the savanna's thinner and drier
//   when      a cell's patches are made the first time the camera comes near it, one cell every third frame, and
//             dropped again far off: the world's build pays nothing
//   the look  v9.2 (the owner: "a random realistic color ... sizes (not all of them will have the same height),
//             and some will be clustered ... placed close to each other randomly ... not neatly arranged ... they
//             will move randomly and in different directions like prohud ... more poly ... small and hard to notice
//             the low-poly look"): blades grow in little tillers (2–4 from one root, fanning out), scattered
//             through each patch; realistic greens from fresh to olive to straw, per blade and per patch; patches
//             strewn at random (no grid), a third of them in clumps; every blade sways on its own (its own
//             direction, speed and phase), under a soft shared gust
//   LOD       each 50 m cell is four 25 m blocks; a block near the camera draws the fine blades (4 segments, a
//             twist), the rest the plain ones (2 segments, fewer, wider): both share the block's instances
//   tiers     High: a patch per 2.1 m², fine within 12 m, out to 50 m; Medium: per 4.2 m², fine within 9 m, out
//             to 40 m; Low: none

import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector2,
  Vector3,
  type Group,
  type Material,
} from "three";

import type { Space } from "../../game/core/space";
import type { TierSpec } from "../../graphics/tiers";
import { inPond, type OpenLayout } from "./naija";
import { patchField } from "./patches";

const CELL = 50;
const BLOCK = 25;

/** Realistic grass greens (sRGB 0–255): fresh, mid, deep, yellow-green, olive; and two dry ones. */
const GREENS: readonly (readonly [number, number, number])[] = [
  [100, 132, 54],
  [88, 122, 48],
  [76, 108, 42],
  [122, 142, 62],
  [110, 118, 58],
];
const DRY: readonly (readonly [number, number, number])[] = [
  [172, 158, 100],
  [150, 140, 84],
];
const lin = (v: number) => Math.pow(Math.min(255, Math.max(0, v)) / 255, 2.2);

/**
 * A patch of blades in a 0.6 m disc: `tillers` little groups (2–4 blades from one root, fanning out) scattered at
 * random, so no two share a line and nothing looks planted. Each blade: its own height (short to tall), width,
 * lean, curve and twist, tapering to a point; coloured per blade, the root only a touch deeper than the tip.
 * `seg` segments a blade (5: fine, near; 2: plain, far). Attributes: aTip (0 root → 1 tip), aSeed (the blade's own
 * random, for its sway).
 */
function patchGeometry(tillers: number, seg: number, widthK: number, seed: number): BufferGeometry {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [];
  const col: number[] = [];
  const tipA: number[] = [];
  const seedA: number[] = [];
  const idx: number[] = [];
  for (let t = 0; t < tillers; t++) {
    const r = Math.sqrt(rnd()) * 0.6;
    const a = rnd() * Math.PI * 2;
    const rx = Math.cos(a) * r;
    const rz = Math.sin(a) * r;
    const n = 2 + Math.floor(rnd() * 3);
    // A tiller's own colour; its blades vary a little round it.
    const dry = rnd() < 0.12;
    const base = dry ? DRY[Math.floor(rnd() * DRY.length)] : GREENS[Math.floor(rnd() * GREENS.length)];
    // Short, medium or tall (the tall ones fewer).
    const hk = rnd();
    const hBase = hk < 0.45 ? 0.12 + rnd() * 0.12 : hk < 0.85 ? 0.22 + rnd() * 0.14 : 0.34 + rnd() * 0.16;
    for (let b = 0; b < n; b++) {
      const h = hBase * (0.75 + rnd() * 0.5);
      const w = (0.008 + rnd() * 0.008) * widthK;
      // Fanning out from the root: each leans its own way.
      const yaw = rnd() * Math.PI * 2;
      const fx = Math.cos(yaw);
      const fz = Math.sin(yaw);
      const lean = (0.12 + rnd() * 0.38) * h;
      const twist = (rnd() - 0.5) * 1.2;
      const ox = rx + (rnd() - 0.5) * 0.03;
      const oz = rz + (rnd() - 0.5) * 0.03;
      const jit = (rnd() - 0.5) * 14;
      const c = [base[0] + jit, base[1] + jit, base[2] + jit * 0.5];
      const bs = rnd();
      const v0 = pos.length / 3;
      for (let k = 0; k <= seg; k++) {
        const u = k / seg;
        const y = h * u * (1 - 0.18 * u * u);
        const off = lean * u * u;
        const cx = ox + fx * off;
        const cz = oz + fz * off;
        // The blade's flat turns slowly up its length (a twist), facing across its lean.
        const ang = yaw + Math.PI / 2 + twist * u;
        const wx = Math.cos(ang);
        const wz = Math.sin(ang);
        const half = k === seg ? 0 : w * (1 - u * 0.82) * (k === 1 ? 1.08 : 1);
        // Root a touch deeper (never dark), tip a touch paler and warmer.
        const m = 0.84 + 0.16 * u;
        const add = u * u * 8;
        const rgb = [lin(c[0] * m + add), lin(c[1] * m + add), lin(c[2] * m + add * 0.3)];
        if (k === seg) {
          pos.push(cx, y, cz);
          col.push(...rgb);
          tipA.push(u);
          seedA.push(bs);
        } else {
          pos.push(cx - wx * half, y, cz - wz * half, cx + wx * half, y, cz + wz * half);
          col.push(...rgb, ...rgb);
          tipA.push(u, u);
          seedA.push(bs, bs);
        }
      }
      for (let k = 0; k < seg - 1; k++) {
        const i0 = v0 + k * 2;
        idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
      const i0 = v0 + (seg - 1) * 2;
      idx.push(i0, i0 + 1, i0 + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("aTip", new Float32BufferAttribute(tipA, 1));
  g.setAttribute("aSeed", new Float32BufferAttribute(seedA, 1));
  // Lit as the ground under it: every normal up.
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** The fine patch (near the camera, the lobby): 7 tillers, 4-segment blades (about 20 blades, 140 triangles). */
export function tuftGeometry(): BufferGeometry {
  return patchGeometry(7, 4, 1, 7);
}

/** The plain patch (further off): 5 tillers, 2-segment blades a little wider (about 15 blades, 45 triangles). */
export function farTuftGeometry(): BufferGeometry {
  return patchGeometry(5, 2, 1.5, 7);
}

/**
 * v9: the wind every swaying thing shares (GLSL, needs `uTime` and the WIND_U uniforms): gusts that travel across
 * the ground as broad waves, and a quick flutter. `org` is the plant's root (world xz); returns the horizontal bend
 * at the tip, metres.
 *
 * v10 (row 7, the owner: "wind should blow randomly after some time of no wind ... in any direction randomly"):
 * the wind has a clock (windStep): a calm spell of 18–40 s (a breath of breeze only), then a gust of 5–11 s from a
 * new direction, rising, rolling and dying away. uWindDir is where it blows to, uGust 0 calm … 1 full gust.
 */
export const WIND_DIR = [0.82, 0.57] as const;
export const WIND_U = { uWindDir: { value: new Vector2(WIND_DIR[0], WIND_DIR[1]) }, uGust: { value: 0 } };
export const WIND_GLSL = `
uniform vec2 uWindDir; uniform float uGust;
vec2 windBend(vec2 org, float t) {
  vec2 dir = uWindDir;
  float wave = dot(org, dir) * 0.07 - t * 1.25;
  float roll = 0.5 + 0.5 * sin(wave) * sin(wave * 0.37 + 1.3);
  roll = roll * roll;
  float gust = uGust * (0.5 + 0.5 * roll);
  float flutter = sin(t * 5.3 + org.x * 1.7 + org.y * 2.3) * 0.25 + sin(t * 8.1 + org.y * 3.1) * 0.12;
  vec2 side = vec2(-dir.y, dir.x);
  return dir * (0.03 + 0.32 * gust) + side * flutter * (0.025 + 0.08 * gust);
}
`;

let windT = 0;
let windK = 0;
let windAt = 0;
const windHash = (k: number, s: number) => {
  let h = Math.imul(k + 1, 374761393) ^ Math.imul(s, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const calmOf = (k: number) => 18 + 22 * windHash(k, 1);
const gustOf = (k: number) => 5 + 6 * windHash(k, 2);
/** Advance the wind's clock (once a frame, by the world): spell k is a calm then a gust. */
export function windStep(dt: number): void {
  windT += dt;
  while (windT - windAt >= calmOf(windK) + gustOf(windK)) {
    windAt += calmOf(windK) + gustOf(windK);
    windK++;
    const a = windHash(windK, 3) * Math.PI * 2;
    WIND_U.uWindDir.value.set(Math.cos(a), Math.sin(a));
  }
  const g = windT - windAt - calmOf(windK);
  const env = g <= 0 ? 0 : Math.min(1, g / 1.2) * Math.min(1, Math.max(0, (gustOf(windK) - g) / 2.2));
  WIND_U.uGust.value = env * (0.8 + 0.2 * Math.sin(windT * 3.1));
}

/**
 * The blades' material: vertex colours, lit as the ground; v9.2: each blade sways on its own (its own direction,
 * speed and phase, from aSeed and where its patch stands), under a soft share of the shared gust. Past
 * `reach * 0.65` from the camera the patches sink away.
 */
export function grassMaterial(pbr: boolean, time: { value: number }, reach: number): Material {
  const m = pbr ? new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.9 }) : new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    Object.assign(sh.uniforms, WIND_U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float aTip;\nattribute float aSeed;" + WIND_GLSL).replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float far = 1.0 - smoothstep(${(reach * 0.65).toFixed(1)}, ${reach.toFixed(1)}, distance(org.xz, cameraPosition.xz));
        transformed.y *= far;
        float tip = aTip * aTip;
        // The blade's own sway: its own heading, speed and phase (no two alike, not all at once).
        float ph = fract(sin(dot(org.xz, vec2(12.99, 78.23))) * 43758.5) * 6.2832 + aSeed * 19.0;
        float hd = aSeed * 6.2832 + ph * 0.37;
        vec2 own = vec2(cos(hd), sin(hd));
        float sp = 0.9 + aSeed * 1.7;
        float sway = sin(uTime * sp + ph) * 0.7 + sin(uTime * sp * 2.13 + ph * 1.7) * 0.3;
        vec2 bend = (windBend(org.xz, uTime) * 0.4 + own * sway * 0.075) * tip;
        // World xz → the patch's own axes (it is only turned and scaled).
        mat4 mi = modelMatrix * instanceMatrix;
        vec2 ax = vec2(mi[0].x, mi[0].z);
        vec2 az = vec2(mi[2].x, mi[2].z);
        transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
        transformed.y -= dot(bend, bend) * 1.2 * aTip / max(1e-3, mi[1].y);
      }`,
    );
    // Lit as the ground is, whichever side faces you (a back face would flip it down: black).
    sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
  };
  m.customProgramCacheKey = () => `grass5:${reach}`;
  return m;
}

/** A per-patch tint (linear multipliers on the blades' own colours): lush green to dry straw, with a little drift. */
export function patchTint(lush: number, r: number, out: Color): Color {
  const dry = Math.min(1, Math.max(0, (0.5 - lush) * 2.4));
  const j = (r - 0.5) * 0.12;
  return out.setRGB(1 + dry * 0.22 + j, 1 - dry * 0.04 + j * 0.6, 0.95 - dry * 0.3);
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();

/** One 25 m block of a cell: its fine and plain meshes share one set of instances; one shows at a time. */
interface Block {
  x0: number;
  z0: number;
  fine: InstancedMesh;
  plain: InstancedMesh;
}

export class GrassField {
  /** Square metres of ground per patch. */
  private readonly area: number;
  private readonly reach: number;
  private readonly nearD: number;
  private readonly fineGeo = tuftGeometry();
  private readonly plainGeo = farTuftGeometry();
  private readonly mat: Material;
  private readonly made = new Map<number, Block[]>();
  private readonly n: number;
  private tick = 0;

  constructor(
    private readonly L: OpenLayout,
    private readonly space: Space,
    spec: TierSpec,
    time: { value: number },
    private readonly group: Group,
  ) {
    this.area = spec.tier >= 2 ? 2.1 : 4.2;
    this.reach = spec.tier >= 2 ? 50 : 40;
    this.nearD = spec.tier >= 2 ? 12 : 9;
    this.n = Math.ceil((L.half * 2) / CELL);
    this.mat = grassMaterial(spec.pbr, time, this.reach);
  }

  /** Make the nearest cell the camera wants (one every third call), drop the far ones, pick fine or plain per block. */
  update(cam: Vector3): void {
    const { n } = this;
    const H = this.L.half;
    const ci = Math.floor((cam.x + H) / CELL);
    const cj = Math.floor((cam.z + H) / CELL);
    const r = Math.ceil(this.reach / CELL) + 1;
    if (this.tick++ % 3 === 0) {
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
    for (const [k, blocks] of this.made) {
      const i = k % n;
      const j = Math.floor(k / n);
      if (Math.abs(i - ci) > r + 2 || Math.abs(j - cj) > r + 2) {
        for (const b of blocks) this.drop(b);
        this.made.delete(k);
        continue;
      }
      // Fine blades only on the blocks the camera is near.
      for (const b of blocks) {
        const dx = Math.max(0, b.x0 - cam.x, cam.x - (b.x0 + BLOCK));
        const dz = Math.max(0, b.z0 - cam.z, cam.z - (b.z0 + BLOCK));
        const near = dx * dx + dz * dz < this.nearD * this.nearD;
        b.fine.visible = near;
        b.plain.visible = !near;
      }
    }
  }

  private drop(b: Block): void {
    this.group.remove(b.fine, b.plain);
    b.fine.dispose();
    b.plain.dispose();
  }

  /**
   * A cell's patches: strewn at random (seeded by the cell), a third of them in clumps of 3–7 close together;
   * thicker where the ground is lush, each its own size and height, a few tall.
   */
  private make(i: number, j: number): Block[] {
    const { L, space } = this;
    const H = L.half;
    const x0 = -H + i * CELL;
    const z0 = -H + j * CELL;
    let s = ((i * 73856093) ^ (j * 19349663)) >>> 0 || 1;
    s = (s % 2147483646) + 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // Per block: x, z, lush, size, height, turn, tint random.
    const pts: number[][] = [[], [], [], []];
    const tryAt = (px: number, pz: number, k: number): void => {
      if (px < x0 || pz < z0 || px >= x0 + CELL || pz >= z0 + CELL) return;
      if (L.groundAt(px, pz) !== "grass") return;
      const lush = patchField(px, pz, 60, 41);
      // Thinner on the open savanna (the noise's low half), thick in the meadows.
      if (lush < 0.35 && rnd() > 0.55) return;
      if (inPond(L.ponds, px, pz, -1)) return;
      if (space.topNear(px, pz, 0.6) > 0.05) return;
      const tall = rnd() < 0.1 ? 1.4 : 1;
      const size = (0.7 + rnd() * 0.45 + lush * 0.25) * k;
      const hgt = size * (0.6 + rnd() * 0.5 + lush * 0.2) * tall;
      const b = (px - x0 < BLOCK ? 0 : 1) + (pz - z0 < BLOCK ? 0 : 2);
      pts[b].push(px, pz, lush, size, hgt, rnd() * 6.2832, rnd());
    };
    const count = Math.round((CELL * CELL) / this.area);
    let made = 0;
    while (made < count) {
      if (rnd() < 0.33) {
        // A clump: 3–7 patches close together, the middle ones a little bigger.
        const cx = x0 + rnd() * CELL;
        const cz = z0 + rnd() * CELL;
        const m = 3 + Math.floor(rnd() * 5);
        for (let q = 0; q < m; q++) {
          const a = rnd() * 6.2832;
          const d = Math.sqrt(rnd()) * 1.1;
          tryAt(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 1.15 - d * 0.2);
        }
        made += m;
      } else {
        tryAt(x0 + rnd() * CELL, z0 + rnd() * CELL, 1);
        made++;
      }
    }
    const blocks: Block[] = [];
    for (let b = 0; b < 4; b++) {
      const P = pts[b];
      const c = P.length / 7;
      if (!c) continue;
      const fine = new InstancedMesh(this.fineGeo, this.mat, c);
      for (let k = 0; k < c; k++) {
        const o = k * 7;
        _q.setFromAxisAngle(_up, P[o + 5]);
        // v9 (row 17): on the ground where it is (the hills), a hair into it.
        fine.setMatrixAt(k, _m.compose(_p.set(P[o], (L.terrain?.at(P[o], P[o + 1]) ?? 0.03) - 0.03, P[o + 1]), _q, _s.set(P[o + 3], P[o + 4], P[o + 3])));
        fine.setColorAt(k, patchTint(P[o + 2], P[o + 6], _c));
      }
      // The plain mesh draws the same instances (one buffer, uploaded once).
      const plain = new InstancedMesh(this.plainGeo, this.mat, c);
      plain.instanceMatrix = fine.instanceMatrix;
      plain.instanceColor = fine.instanceColor;
      for (const im of [fine, plain]) {
        im.computeBoundingSphere();
        im.receiveShadow = true;
        im.updateMatrixWorld(true);
        im.visible = im === plain;
        this.group.add(im);
      }
      blocks.push({ x0: x0 + (b & 1 ? BLOCK : 0), z0: z0 + (b & 2 ? BLOCK : 0), fine, plain });
    }
    return blocks;
  }

  dispose(): void {
    for (const blocks of this.made.values()) for (const b of blocks) this.group.remove(b.fine, b.plain);
    this.made.clear();
    this.fineGeo.dispose();
    this.plainGeo.dispose();
    this.mat.dispose();
  }
}
