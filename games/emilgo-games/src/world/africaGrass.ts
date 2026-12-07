// v10 (row 12): the Africa world's grass, in place of grass.ts's drawn tufts there.
//
// v11 (the owner: "Why are there grasses ... floating on air?", "What is this green grass assets remove it or replace
// it with something more realistic. I do not want a sharp edge"): the three downloaded patches are gone. They were
// 37k–151k-triangle scans cut to ~400 triangles for Medium (their blades merged into big flat green shards), and each
// was 5–22 m across, laid flat at its middle's height: on a slope its low side hung in the air. Now:
//
//   which      clumps of real blades (bladeGrass.ts), by biome where the ground is grass: forest and wet highland the
//              lush green ones, savanna mixed green and straw, the Sahel and the karoo tall dry straw; each clump
//              its own shade so no two read alike
//   where      strewn at random through each 50 m cell (seeded by the cell: no grid), on the grass ground only,
//              where nothing stands, thick in some places and thin in others (a small clumping field), each one
//              seated on the lowest ground under it, its roots a few cm in (0.6 m across: nothing hangs)
//   when       a cell is made the first time the camera comes near it (one every third frame) and dropped far off
//   the look   the shared wind (grass.ts WIND_GLSL) bends each blade by its height, so gusts roll across the
//              ground; lit as the ground (normal up: no black backs); past 65% of the reach it sinks away
//   tiers      Low: none (as before). Medium: CLUMPS[1] tries a cell, out to 40 m. High/Max: more, out to 50 m.
//              Drawn as the props are (P7): one draw per kind for every cell in front of the camera (a cell beside
//              or behind it only when close), refilled when a cell comes or goes, the camera crosses a cell or turns 20°.
//
// The stones (v11, row 8): heaps from the downloaded rocks, seated the same way.

import { Color, DoubleSide, DynamicDrawUsage, type Group, InstancedMesh, type Material, Matrix4, MeshLambertMaterial, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { africaMesh, type AfricaMesh } from "../assets/africa";
import { AFRICA_MODELS } from "../content/africaModels";
import type { Space } from "../game/core/space";
import type { TierSpec } from "../graphics/tiers";
import { biomeAt } from "../maps/open/africa";
import { WIND_GLSL, WIND_U } from "../maps/open/grass";
import type { OpenLayout } from "../maps/open/naija";
import { patchField } from "../maps/open/patches";
import { BLADE_TOP, bladeClump, type BladeKind } from "./bladeGrass";
import { warmUp } from "../graphics/warm";

const CELL = 50;
/** Clumps tried per 50 m cell by tier (a share stays, by the clumping field). */
const CLUMPS = [0, 2200, 3800, 4800];
/** A cell beside or behind the camera still drawn within this (m); in front, out to the reach. */
const NEAR = 14;
/** Cells drawn when their bearing from the camera is within this of its heading (the screen's half-width + margin). */
const HALF_VIEW = (78 * Math.PI) / 180;
/** Every clump within FULL m of the camera; past it a share of them (FAR by tier: the rest sink away there anyway). */
const FULL = 22;
const FAR = [0, 0.35, 0.45, 0.55];
/** Refill after the camera moved this far (the full ring follows it). */
const REFILL_MOVE = 5;
const KINDS = ["lush", "mix", "dry", "rocks"] as const;
const BLADES: ReadonlySet<string> = new Set(["lush", "mix", "dry"]);
/** Stone heaps per 50 m cell by biome. */
const STONES_PER: Partial<Record<string, number>> = { desert: 56, karoo: 64, sahel: 48, highland: 64, savanna: 36, forest: 12, beach: 12 };
type Kind = (typeof KINDS)[number];
/** Each kind's scale range. */
const KIND: Record<Kind, { s: [number, number] }> = {
  lush: { s: [0.8, 1.25] },
  mix: { s: [0.8, 1.3] },
  dry: { s: [0.8, 1.2] },
  rocks: { s: [0.07, 0.15] },
};
/** Each blade kind's shade range (sRGB, the tips': the roots are darker), from its driest to its greenest. */
const TINT: Record<BladeKind, [number, number]> = {
  lush: [0x6e7438, 0x4f682c],
  mix: [0x948a4c, 0x747c42],
  dry: [0x9c8650, 0x877a46],
};

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();
const _c2 = new Color();

/** A cell's tufts by kind: 16 floats (matrix) and 3 (tint) per tuft. */
interface Cell {
  cx: number;
  cz: number;
  mats: Record<Kind, Float32Array>;
  cols: Record<Kind, Float32Array>;
  /** Each tuft's own 0–1 (whether it stays past FULL). */
  keep: Record<Kind, Float32Array>;
}

/** One kind's draws: a mesh per part, all sharing one matrix and one tint buffer. */
interface Pool {
  ims: InstancedMesh[];
  cap: number;
  /** v11: its shaders compiled (drawn only then), and that compile. */
  ready: boolean;
  warm: Promise<void>;
}

export class AfricaGrass {
  private readonly reach: number;
  private readonly n: number;
  private readonly made = new Map<number, Cell>();
  private readonly pools = new Map<Kind, Pool>();
  private dirty = false;
  private lastCell = -1;
  private lastYaw = 1e9;
  private lastX = 1e9;
  private lastZ = 1e9;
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
    if (import.meta.env.DEV) (window as unknown as { __afGrass: AfricaGrass }).__afGrass = this;
  }

  /** Dev: what each kind draws now. */
  stats(): Record<string, { n: number; tris: number; loaded: boolean }> {
    const out: Record<string, { n: number; tris: number; loaded: boolean }> = {};
    for (const k of KINDS) {
      const p = this.pools.get(k);
      const mod = this.models.get(k);
      const per = mod ? mod.mesh.parts.reduce((a, q) => a + (q.geometry.index?.count ?? q.geometry.attributes.position.count) / 3, 0) : 0;
      const n = p?.ims[0]?.count ?? 0;
      out[k] = { n, tris: Math.round(n * per), loaded: !!mod };
    }
    return out;
  }

  private load(): void {
    if (this.loading) return;
    this.loading = true;
    for (const k of KINDS) {
      if (BLADES.has(k)) {
        const geometry = bladeClump(k as BladeKind, k.length * 7 + 3);
        const base = this.spec.pbr ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }) : new MeshLambertMaterial({ vertexColors: true });
        const mesh: AfricaMesh = { id: k, level: 0, parts: [{ geometry, material: base }], tris: (geometry.index?.count ?? 0) / 3 };
        this.models.set(k, { mesh, mats: [this.sway(base, BLADE_TOP)], h: BLADE_TOP });
        base.dispose();
        continue;
      }
      void africaMesh(k, 0, this.spec.pbr).then((m) => {
        if (!m) return void this.models.set(k, null);
        const h = AFRICA_MODELS[k]?.size[1] ?? 1;
        this.models.set(k, { mesh: m, mats: m.parts.map((p) => p.material), h });
        // (The cells already hold its places: drawn from the next refill.)
        this.dirty = true;
      });
    }
  }

  /** The model's own material, bent by the shared wind (by height in the patch), lit as the ground, sinking far off. */
  private sway(src: Material, h: number): Material {
    const m = src.clone();
    m.side = DoubleSide;
    const reach = this.reach;
    const uH = { value: h };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.uniforms.uH = uH;
      Object.assign(sh.uniforms, WIND_U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uH;" + WIND_GLSL).replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          mat4 mi = modelMatrix * instanceMatrix;
          vec3 org = (mi * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec3 wp = (mi * vec4(transformed, 1.0)).xyz;
          float far = 1.0 - smoothstep(${(reach * 0.65).toFixed(1)}, ${reach.toFixed(1)}, distance(org.xz, cameraPosition.xz));
          float tip = clamp(transformed.y / uH, 0.0, 1.0);
          tip *= tip;
          float ph = fract(sin(dot(floor(wp.xz * 1.7), vec2(12.99, 78.23))) * 43758.5) * 6.2832;
          vec2 own = vec2(cos(ph), sin(ph)) * sin(uTime * (1.1 + ph * 0.2) + ph) * 0.05;
          vec2 bend = (windBend(wp.xz, uTime) * 0.55 + own) * tip * min(1.5, uH / 0.6);
          vec2 ax = vec2(mi[0].x, mi[0].z);
          vec2 az = vec2(mi[2].x, mi[2].z);
          transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
          transformed.y *= far;
        }`,
      );
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
    };
    m.customProgramCacheKey = () => `af-grass2:${reach}`;
    return m;
  }

  /** v11: the grass and stones ready before the match shows (their model fetched, their shaders compiled). */
  async preload(): Promise<void> {
    this.load();
    await africaMesh("rocks", 0, this.spec.pbr);
    const waits: Promise<void>[] = [];
    for (const k of KINDS) {
      const mod = this.models.get(k);
      const p = mod ? this.pool(k, mod, 1) : null;
      if (p) waits.push(p.warm);
    }
    await Promise.all(waits);
  }

  update(cam: Vector3, focus: Vector3 = cam): void {
    this.load();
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
      if (best >= 0) {
        this.made.set(best, this.make(best % n, Math.floor(best / n)));
        this.dirty = true;
      }
    }
    for (const k of this.made.keys()) {
      if (Math.abs((k % n) - ci) > r + 2 || Math.abs(Math.floor(k / n) - cj) > r + 2) {
        this.made.delete(k);
        this.dirty = true;
      }
    }
    // Refill when a cell came or went, the camera crossed into another cell, moved REFILL_MOVE or turned 20°.
    const here = cj * n + ci;
    const hx = focus.x - cam.x;
    const hz = focus.z - cam.z;
    const yaw = hx * hx + hz * hz > 1e-4 ? Math.atan2(hx, hz) : this.lastYaw;
    let turn = Math.abs(yaw - this.lastYaw);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    if (this.dirty || here !== this.lastCell || turn > 0.35 || Math.hypot(cam.x - this.lastX, cam.z - this.lastZ) > REFILL_MOVE) {
      this.dirty = false;
      this.lastCell = here;
      this.lastYaw = yaw;
      this.lastX = cam.x;
      this.lastZ = cam.z;
      this.fill(cam, yaw);
    }
  }

  /** Copy the tufts of every cell in sight into each kind's buffers. */
  private fill(cam: Vector3, yaw: number): void {
    const use: Cell[] = [];
    for (const c of this.made.values()) {
      const dx = Math.max(0, Math.abs(cam.x - c.cx) - CELL / 2);
      const dz = Math.max(0, Math.abs(cam.z - c.cz) - CELL / 2);
      const d = Math.hypot(dx, dz);
      if (d > this.reach) continue;
      if (d > NEAR) {
        // In front: some corner of the cell within the cone round the heading.
        let ok = false;
        for (let q = 0; q < 4 && !ok; q++) {
          const ax = c.cx + (q & 1 ? 1 : -1) * (CELL / 2) - cam.x;
          const az = c.cz + (q & 2 ? 1 : -1) * (CELL / 2) - cam.z;
          let a = Math.abs(Math.atan2(ax, az) - yaw);
          if (a > Math.PI) a = 2 * Math.PI - a;
          ok = a < HALF_VIEW;
        }
        if (!ok) continue;
      }
      use.push(c);
    }
    for (const k of KINDS) {
      const mod = this.models.get(k);
      if (!mod) continue;
      let total = 0;
      for (const c of use) total += c.mats[k].length / 16;
      const pool = this.pool(k, mod, total);
      if (!pool) continue;
      const first = pool.ims[0];
      const M = first.instanceMatrix.array as Float32Array;
      const C = first.instanceColor!.array as Float32Array;
      const far = FAR[this.spec.tier] ?? 0.65;
      const full2 = FULL * FULL;
      let o = 0;
      for (const c of use) {
        const cm = c.mats[k];
        const cc = c.cols[k];
        const cnt = cm.length / 16;
        for (let q = 0; q < cnt; q++) {
          const dx = cm[q * 16 + 12] - cam.x;
          const dz = cm[q * 16 + 14] - cam.z;
          // Past FULL a fixed share (each tuft's own number), so the same ones stay as the camera moves.
          if (dx * dx + dz * dz > full2 && c.keep[k][q] > far) continue;
          M.set(cm.subarray(q * 16, q * 16 + 16), o * 16);
          C.set(cc.subarray(q * 3, q * 3 + 3), o * 3);
          o++;
        }
      }
      first.instanceMatrix.clearUpdateRanges();
      first.instanceMatrix.addUpdateRange(0, o * 16);
      first.instanceMatrix.needsUpdate = true;
      first.instanceColor!.clearUpdateRanges();
      first.instanceColor!.addUpdateRange(0, o * 3);
      first.instanceColor!.needsUpdate = true;
      for (const im of pool.ims) {
        im.count = o;
        im.visible = o > 0 && pool.ready;
        if (o) im.computeBoundingSphere();
      }
    }
  }

  /** The kind's meshes, made (or made again, larger) to hold `need` tufts; null while it has none to draw. */
  private pool(k: Kind, mod: { mesh: AfricaMesh; mats: Material[] }, need: number): Pool | null {
    let p = this.pools.get(k);
    if (p && p.cap >= need) return p;
    if (!p && !need) return null;
    if (p) for (const im of p.ims) this.dropMesh(im);
    const cap = Math.max(256, Math.ceil(need * 1.4));
    const ims: InstancedMesh[] = [];
    for (let pi = 0; pi < mod.mesh.parts.length; pi++) {
      const im = new InstancedMesh(mod.mesh.parts[pi].geometry, mod.mats[pi], cap);
      if (pi === 0) {
        im.instanceMatrix.setUsage(DynamicDrawUsage);
        im.setColorAt(0, _c.setRGB(1, 1, 1));
        im.instanceColor!.setUsage(DynamicDrawUsage);
      } else {
        // The other parts draw the same tufts (one buffer).
        im.instanceMatrix = ims[0].instanceMatrix;
        im.instanceColor = ims[0].instanceColor;
      }
      im.count = 0;
      im.receiveShadow = this.spec.shadows;
      im.matrixAutoUpdate = false;
      im.updateMatrixWorld(true);
      this.group.add(im);
      ims.push(im);
    }
    const ready = !!p?.ready;
    const q: Pool = { ims, cap, ready, warm: Promise.resolve() };
    this.pools.set(k, q);
    if (!ready)
      q.warm = warmUp(ims).then(() => {
        q.ready = true;
        this.dirty = true;
      });
    return q;
  }

  private dropMesh(im: InstancedMesh): void {
    this.group.remove(im);
    im.dispose();
  }

  private make(i: number, j: number): Cell {
    const { L, space } = this;
    const H = L.half;
    const x0 = -H + i * CELL;
    const z0 = -H + j * CELL;
    let s = ((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995) >>> 0 || 1;
    s = (s % 2147483646) + 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts: Record<Kind, number[]> = { lush: [], mix: [], dry: [], rocks: [] };
    const at = (x: number, z: number) => L.terrain?.at(x, z) ?? 0;
    /** The lowest ground under something r across round (x, z): seated there, no side of it hangs. */
    const seat = (x: number, z: number, r: number) => {
      let y = at(x, z);
      for (let q = 0; q < 6; q++) y = Math.min(y, at(x + Math.cos(q * 1.047) * r, z + Math.sin(q * 1.047) * r));
      return y;
    };
    // The clumps: a point, its biome picks the kind; it stays where the clumping field is thick enough.
    const tries = CLUMPS[this.spec.tier] ?? CLUMPS[3];
    for (let t = 0; t < tries; t++) {
      const x = x0 + rnd() * CELL;
      const z = z0 + rnd() * CELL;
      const a = rnd() * 6.2832;
      const u = rnd();
      const v = rnd();
      const w = rnd();
      if (L.groundAt(x, z) !== "grass") continue;
      const y0 = at(x, z);
      const b = biomeAt(x, z, y0);
      const lush = patchField(x, z, 60, 41);
      // Thick in places, thin or bare between (tufts gather; a lawn's evenness reads false).
      const thick = patchField(x, z, 7, 47);
      if (u > 0.2 + 0.8 * thick * thick) continue;
      const dry = b === "sahel" || b === "karoo" || b === "desert";
      const k: Kind = dry || lush < 0.28 ? "dry" : b === "forest" || (b === "highland" && lush > 0.5) || lush > 0.62 ? "lush" : "mix";
      if (k === "dry" && w > 0.55) continue;
      if (space.topNear(x, z, 0.5) > 0.05) continue;
      const sc = KIND[k].s[0] + (KIND[k].s[1] - KIND[k].s[0]) * v;
      pts[k].push(x, seat(x, z, 0.3 * sc) - 0.04, z, a, sc, Math.min(1, Math.max(0, lush * 1.4 - 0.2)), rnd());
    }
    // The stones (v11): a heap where the ground is open, by biome.
    const st = 96;
    for (let t = 0; t < st; t++) {
      const x = x0 + rnd() * CELL;
      const z = z0 + rnd() * CELL;
      const a = rnd() * 6.2832;
      const u = rnd();
      const ground = L.groundAt(x, z);
      if (ground !== "grass" && ground !== "earth" && ground !== "sand") continue;
      const y = at(x, z);
      if (y < 0.4) continue;
      const b = biomeAt(x, z, y);
      const per = STONES_PER[b] ?? 0;
      if (u * 96 > per) continue;
      if (space.topNear(x, z, 1.2) > 0.05) continue;
      const sc = KIND.rocks.s[0] + (KIND.rocks.s[1] - KIND.rocks.s[0]) * rnd();
      const r = ((AFRICA_MODELS.rocks?.size[0] ?? 12) / 2) * sc * 0.8;
      // (−1: a stone's grey, not a grass tint.)
      pts.rocks.push(x, seat(x, z, r) - 0.05, z, a, sc, -1, rnd());
    }
    const mats = {} as Record<Kind, Float32Array>;
    const cols = {} as Record<Kind, Float32Array>;
    const keep = {} as Record<Kind, Float32Array>;
    for (const k of KINDS) {
      const P = pts[k];
      const c = P.length / 7;
      const M = (mats[k] = new Float32Array(c * 16));
      const C = (cols[k] = new Float32Array(c * 3));
      const K = (keep[k] = new Float32Array(c));
      for (let q = 0; q < c; q++) {
        const o = q * 7;
        K[q] = rnd();
        _q.setFromAxisAngle(_up, P[o + 3]);
        _m.compose(_p.set(P[o], P[o + 1], P[o + 2]), _q, _s.set(P[o + 4], P[o + 4] * (0.85 + P[o + 6] * 0.3), P[o + 4])).toArray(M, q * 16);
        // (Stones: the red rock's orange cooled toward weathered grey.)
        if (P[o + 5] < 0) _c.setRGB(0.72, 0.76, 0.82).multiplyScalar(0.85 + 0.3 * P[o + 6]);
        else {
          const [dryHex, wetHex] = TINT[k as BladeKind];
          _c.setHex(dryHex).lerp(_c2.setHex(wetHex), P[o + 5]).multiplyScalar(0.88 + 0.24 * P[o + 6]);
        }
        _c.toArray(C, q * 3);
      }
    }
    return { cx: x0 + CELL / 2, cz: z0 + CELL / 2, mats, cols, keep };
  }

  dispose(): void {
    for (const p of this.pools.values()) for (const im of p.ims) this.dropMesh(im);
    this.pools.clear();
    this.made.clear();
    for (const [k, m] of this.models) {
      for (const mat of m?.mats ?? []) mat.dispose();
      if (BLADES.has(k)) for (const p of m?.mesh.parts ?? []) p.geometry.dispose();
    }
  }
}
