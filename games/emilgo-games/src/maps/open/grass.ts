// Grass, close to (v6 max, 3.3/3.4: "the mangrove's stones, river and grass", the v4 forest's meadow). Tufts of
// blades on the grass ground round the camera: patches of single blades of geometry, scattered.
//
//   where     the grass ground only (the layout's groundAt), where nothing stands (space.topNear), not in
//             standing water; the forest's floor thicker, the savanna's thinner and drier
//   when      a cell's tufts are made the first time the camera comes near it (a few hundred tests: about a
//             millisecond), one cell a frame, and dropped again far off: the world's build pays nothing
//   the look  each patch its own size, turn and green (drier where the noise says so); lit as the ground is
//             (the normals point up); v9.1: real blades, each standing alone, bright weed greens, no dark root,
//             the shared wind's gusts; far off they sink into the ground instead of popping out
//   tiers     High: a tuft every 1.7 m, out to 60 m; Medium: every 2.4 m, out to 42 m; Low: none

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
  Vector3,
  type Group,
  type Material,
} from "three";

import type { Space } from "../../game/core/space";
import type { TierSpec } from "../../graphics/tiers";
import { inPond, type OpenLayout } from "./naija";
import { patchField } from "./patches";

const CELL = 50;

/**
 * v9.1 (the owner: "the base of the grass should not be dark or black because it makes it look like a 2d grass
 * ... each strand of grasses can stand alone in any place ... these are weeds so lighten their colours, very
 * bright"): no picture cards any more. A patch is BLADES real blades of geometry, each standing alone at its own
 * spot in a 0.75 m disc (no shared root line), its own height, turn, lean and curve, tapering to a point; bright
 * weed greens (a few straw ones), the root only a touch deeper than the tip. Opaque (no alpha test: cheaper on
 * phones, no overdraw); 5 triangles a blade.
 */
const BLADES = 14;
const SEG = 3;

export function tuftGeometry(): BufferGeometry {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [];
  const col: number[] = [];
  const tipA: number[] = [];
  const idx: number[] = [];
  // Bright weed greens (sRGB 0–255), and straw.
  const greens = [
    [150, 196, 72],
    [172, 210, 86],
    [128, 182, 64],
    [190, 214, 98],
  ];
  const straw = [214, 200, 128];
  const lin = (v: number) => Math.pow(v / 255, 2.2);
  for (let b = 0; b < BLADES; b++) {
    // Anywhere in the disc (uniform), so no two share a line.
    const r = Math.sqrt(rnd()) * 0.75;
    const a = rnd() * Math.PI * 2;
    const ox = Math.cos(a) * r;
    const oz = Math.sin(a) * r;
    const h = 0.32 + rnd() * 0.42;
    const w = 0.011 + rnd() * 0.011;
    const yaw = rnd() * Math.PI * 2;
    const fx = Math.cos(yaw);
    const fz = Math.sin(yaw);
    // The lean: the blade's spine curves over toward its facing (a weed's leaf droops).
    const lean = (0.1 + rnd() * 0.3) * h;
    const dry = rnd() < 0.1;
    const c = dry ? straw : greens[Math.floor(rnd() * greens.length)];
    const v0 = pos.length / 3;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG;
      const y = h * t;
      const off = lean * t * t;
      const cx = ox - fz * off;
      const cz = oz + fx * off;
      // A leaf's shape: full at the root, a slight belly, then the point.
      const half = k === SEG ? 0 : w * (1 - t * 0.85) * (k === 1 ? 1.05 : 1);
      // The root only a little deeper than the tip (never dark), the tip a touch paler.
      const m = 0.86 + 0.14 * t;
      const add = t * t * 10;
      const rgb = [lin(c[0] * m + add), lin(c[1] * m + add), lin(c[2] * m + add * 0.4)];
      if (k === SEG) {
        pos.push(cx, y, cz);
        col.push(...rgb);
        tipA.push(t);
      } else {
        pos.push(cx - fx * half, y, cz - fz * half, cx + fx * half, y, cz + fz * half);
        col.push(...rgb, ...rgb);
        tipA.push(t, t);
      }
    }
    for (let k = 0; k < SEG - 1; k++) {
      const i0 = v0 + k * 2;
      idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
    }
    const i0 = v0 + (SEG - 1) * 2;
    idx.push(i0, i0 + 1, i0 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("aTip", new Float32BufferAttribute(tipA, 1));
  // Lit as the ground under it: every normal up.
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  g.setAttribute("normal", new Float32BufferAttribute(n, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * v9: the wind every swaying thing shares (GLSL, needs `uTime`): a steady push along WIND_DIR, gusts that travel
 * across the ground as broad waves, and a quick flutter. `org` is the plant's root (world xz); returns the
 * horizontal bend at the tip, metres.
 */
export const WIND_DIR = [0.82, 0.57] as const;
export const WIND_GLSL = `
vec2 windBend(vec2 org, float t) {
  vec2 dir = vec2(${WIND_DIR[0]}, ${WIND_DIR[1]});
  float wave = dot(org, dir) * 0.07 - t * 1.25;
  float gust = 0.5 + 0.5 * sin(wave) * sin(wave * 0.37 + 1.3);
  gust = gust * gust;
  float flutter = sin(t * 5.3 + org.x * 1.7 + org.y * 2.3) * 0.25 + sin(t * 8.1 + org.y * 3.1) * 0.12;
  vec2 side = vec2(-dir.y, dir.x);
  return dir * (0.05 + 0.22 * gust) + side * flutter * (0.04 + 0.06 * gust);
}
`;

/** The blades' material: vertex colours, lit as the ground, bent by the shared wind; past `reach * 0.65` from the camera they sink away. */
export function grassMaterial(pbr: boolean, time: { value: number }, reach: number): Material {
  const m = pbr ? new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.9 }) : new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float aTip;" + WIND_GLSL).replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        // Far off, the patch sinks into the ground (no popping at the edge of the reach).
        float far = 1.0 - smoothstep(${(reach * 0.65).toFixed(1)}, ${reach.toFixed(1)}, distance(org.xz, cameraPosition.xz));
        transformed.y *= far;
        float tip = aTip;
        // Bent by the shared wind (a curve: tip squared), each blade with its own flutter.
        vec2 bend = windBend(org.xz, uTime) * tip * tip;
        bend += vec2(sin(uTime * 6.1 + position.x * 23.0), cos(uTime * 5.3 + position.z * 19.0)) * 0.025 * tip;
        // World xz → the patch's own axes (it is only turned and scaled).
        mat4 mi = modelMatrix * instanceMatrix;
        vec2 ax = vec2(mi[0].x, mi[0].z);
        vec2 az = vec2(mi[2].x, mi[2].z);
        transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
        transformed.y -= dot(bend, bend) * 0.9 * tip / max(1e-3, mi[1].y);
      }`,
    );
    // Lit as the ground is, whichever side faces you (a back face would flip it down: black).
    sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
  };
  m.customProgramCacheKey = () => `grass4:${reach}`;
  return m;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();

export class GrassField {
  private readonly step: number;
  private readonly reach: number;
  private readonly geo = tuftGeometry();
  private readonly mat: Material;
  private readonly made = new Map<number, InstancedMesh | null>();
  private readonly n: number;
  private tick = 0;

  constructor(
    private readonly L: OpenLayout,
    private readonly space: Space,
    spec: TierSpec,
    time: { value: number },
    private readonly group: Group,
  ) {
    this.step = spec.tier >= 2 ? 1.4 : 2;
    this.reach = spec.tier >= 2 ? 60 : 42;
    this.n = Math.ceil((L.half * 2) / CELL);
    this.mat = grassMaterial(spec.pbr, time, this.reach);
  }

  /** Make the nearest cell the camera wants (one every third call: about 2 ms each on a laptop), drop the far ones. */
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
          // The camera's distance to the cell's square.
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
    // Drop what's well behind.
    for (const [k, m] of this.made) {
      const i = k % n;
      const j = Math.floor(k / n);
      if (Math.abs(i - ci) <= r + 2 && Math.abs(j - cj) <= r + 2) continue;
      if (m) {
        this.group.remove(m);
        m.dispose();
      }
      this.made.delete(k);
    }
  }

  private make(i: number, j: number): InstancedMesh | null {
    const { L, space, step } = this;
    const H = L.half;
    const x0 = -H + i * CELL;
    const z0 = -H + j * CELL;
    const pts: number[] = [];
    // A jittered grid: each square's tuft somewhere in it (a hash of where).
    for (let z = z0; z < z0 + CELL; z += step) {
      for (let x = x0; x < x0 + CELL; x += step) {
        const h1 = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
        const h2 = Math.sin(x * 39.3468 + z * 11.135) * 24634.6345;
        const fx = h1 - Math.floor(h1);
        const fz = h2 - Math.floor(h2);
        const px = x + fx * step;
        const pz = z + fz * step;
        if (L.groundAt(px, pz) !== "grass") continue;
        // Thinner on the open savanna (the noise's low half), thick in the places' meadows.
        const lush = patchField(px, pz, 60, 41);
        if (lush < 0.35 && fx > 0.55) continue;
        if (inPond(L.ponds, px, pz, -1)) continue;
        if (space.topNear(px, pz, 0.7) > 0.05) continue;
        pts.push(px, pz, lush, fz);
      }
    }
    if (!pts.length) return null;
    const count = pts.length / 4;
    const im = new InstancedMesh(this.geo, this.mat, count);
    for (let k = 0; k < count; k++) {
      const [px, pz, lush, f] = [pts[k * 4], pts[k * 4 + 1], pts[k * 4 + 2], pts[k * 4 + 3]];
      const s = 0.7 + f * 0.8 + lush * 0.4;
      _q.setFromAxisAngle(_up, f * 6.283);
      im.setMatrixAt(k, _m.compose(_p.set(px, 0, pz), _q, _s.set(s, s * (0.7 + lush * 0.4), s)));
      // Lush green to dry straw.
      const dry = Math.min(1, Math.max(0, (0.55 - lush) * 2.2));
      im.setColorAt(k, _c.setRGB(1 + dry * 0.12, 1 - dry * 0.04, 0.94 - dry * 0.22));
    }
    im.computeBoundingSphere();
    im.receiveShadow = true;
    im.updateMatrixWorld(true);
    this.group.add(im);
    return im;
  }

  dispose(): void {
    for (const m of this.made.values()) if (m) this.group.remove(m);
    this.made.clear();
    this.geo.dispose();
    this.mat.dispose();
  }
}
