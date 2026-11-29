// v9 (the owner: "when bullets hit walls, floors, cars, or props, there should be realistic, permanent damage
// (bullet holes, scorch marks, chipped concrete). These decals should not fade away over time ... efficiently so
// it doesn't tank performance or memory"):
//
//   holes     where a round strikes a wall, a roof or the ground: a hole on the face it met, by what it is made of
//             (chipped concrete and plaster, bare metal, splintered wood, a pock in soil and grass); lit like the
//             wall round it, never fading
//   scorch    where a fuel drum blows: a burnt star on the ground, never fading
//   chips     the bits a hit knocks off (concrete grit, splinters, clods), flying out and falling: half a second
//
// Memory and cost stay fixed: one instanced draw for every hole (a quad each), one for the scorch, one for the
// chips; the pools are made once, at the match's start, sized by tier (holes 160 / 400 / 800). When a pool is full
// the oldest mark gives way to the new (a ring), so the newest fights always show. Only the changed instances go up
// to the GPU.

import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
} from "three";

import type { RayHit, Space } from "../game/core/space";
import type { Surface } from "../maps/registry";
import type { Tier } from "../graphics/tiers";

/** What a hole looks like: the atlas cell (2 × 2). */
export type MarkKind = "concrete" | "metal" | "wood" | "soil";
const CELL: Record<MarkKind, [number, number]> = { concrete: [0, 1], metal: [1, 1], wood: [0, 0], soil: [1, 0] };
/** A hole's size range (m): a round's own hole is small, its chipped crater wider. */
const SIZE: Record<MarkKind, [number, number]> = { concrete: [0.09, 0.15], metal: [0.05, 0.08], wood: [0.07, 0.11], soil: [0.12, 0.2] };
/** The chips a hit throws: colour, how many. Metal throws sparks (the guns' puff), not chips. */
const CHIP: Record<MarkKind, [number, number]> = { concrete: [0x9a948a, 5], metal: [0, 0], wood: [0x7a5530, 4], soil: [0x4b3b26, 4] };

const HOLES = [160, 400, 800] as const;
const SCORCH = [12, 24, 40] as const;
const CHIPS = 64;

/** Which mark a surface takes (null: none, as on water). */
export function markFor(s: Surface): MarkKind | null {
  switch (s) {
    case "metal":
      return "metal";
    case "wood":
      return "wood";
    case "grass":
    case "sand":
      return "soil";
    case "water":
    case "puddle":
      return null;
    default:
      return "concrete";
  }
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A jagged ring (r ± jag), as a closed path. */
function jagged(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, jag: number, n: number, rnd: () => number): void {
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 - jag + rnd() * jag * 2);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

/** The four holes, painted once: 2 × 2 cells of `S` px, each a hole on a clear ground (alpha is the mark). */
function holeAtlas(S: number): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = S * 2;
  const g = c.getContext("2d")!;
  const rnd = rng(9091);
  const cell = (k: MarkKind, paint: (cx: number, cy: number, r: number) => void) => {
    const [u, v] = CELL[k];
    g.save();
    g.beginPath();
    g.rect(u * S, (1 - v) * S, S, S);
    g.clip();
    paint(u * S + S / 2, (1 - v) * S + S / 2, S / 2);
    g.restore();
  };
  // Concrete and plaster: a crater of chipped-off render (paler, rough), cracks running out, a dark hole at its heart.
  cell("concrete", (cx, cy, R) => {
    const dust = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 0.98);
    dust.addColorStop(0, "rgba(60,56,50,0.55)");
    dust.addColorStop(1, "rgba(60,56,50,0)");
    g.fillStyle = dust;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
    g.strokeStyle = "rgba(38,34,30,0.75)";
    for (let k = 0; k < 6; k++) {
      let a = rnd() * Math.PI * 2;
      let x = cx;
      let y = cy;
      g.lineWidth = 1.6 - k * 0.15;
      g.beginPath();
      g.moveTo(x, y);
      const len = R * (0.45 + rnd() * 0.45);
      for (let s = 0; s < 5; s++) {
        a += (rnd() - 0.5) * 0.9;
        x += Math.cos(a) * (len / 5);
        y += Math.sin(a) * (len / 5);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    jagged(g, cx, cy, R * 0.52, 0.28, 22, rnd);
    g.fillStyle = "rgba(150,144,134,0.72)";
    g.fill();
    // The crater's rough floor, shaded toward its lower side.
    for (let k = 0; k < 140; k++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * R * 0.48;
      const l = 96 + rnd() * 60;
      g.fillStyle = `rgba(${l},${l - 6},${l - 14},${0.35 + rnd() * 0.35})`;
      g.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
    const shade = g.createLinearGradient(cx, cy - R * 0.5, cx, cy + R * 0.5);
    shade.addColorStop(0, "rgba(40,36,32,0.45)");
    shade.addColorStop(1, "rgba(255,250,240,0.12)");
    jagged(g, cx, cy, R * 0.46, 0.22, 18, rnd);
    g.fillStyle = shade;
    g.fill();
    jagged(g, cx, cy, R * 0.17, 0.25, 12, rnd);
    g.fillStyle = "rgba(14,12,11,1)";
    g.fill();
  });
  // Metal: a punched hole with a bright ring of bare steel, burnt paint round it.
  cell("metal", (cx, cy, R) => {
    const burn = g.createRadialGradient(cx, cy, R * 0.25, cx, cy, R * 0.9);
    burn.addColorStop(0, "rgba(30,24,20,0.85)");
    burn.addColorStop(0.6, "rgba(70,50,30,0.35)");
    burn.addColorStop(1, "rgba(70,50,30,0)");
    g.fillStyle = burn;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
    g.beginPath();
    g.arc(cx, cy, R * 0.36, 0, Math.PI * 2);
    g.fillStyle = "rgba(176,180,186,0.9)";
    g.fill();
    g.beginPath();
    g.arc(cx, cy, R * 0.3, 0, Math.PI * 2);
    g.fillStyle = "rgba(96,98,102,1)";
    g.fill();
    jagged(g, cx, cy, R * 0.24, 0.1, 14, rnd);
    g.fillStyle = "rgba(8,8,9,1)";
    g.fill();
  });
  // Wood: a torn hole, splinters lifted along the grain.
  cell("wood", (cx, cy, R) => {
    const stain = g.createRadialGradient(cx, cy, R * 0.15, cx, cy, R * 0.85);
    stain.addColorStop(0, "rgba(40,26,14,0.7)");
    stain.addColorStop(1, "rgba(40,26,14,0)");
    g.fillStyle = stain;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
    for (let k = 0; k < 16; k++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const x = cx + (rnd() - 0.5) * R * 0.5;
      const len = R * (0.25 + rnd() * 0.5);
      g.strokeStyle = rnd() < 0.5 ? "rgba(214,176,120,0.95)" : "rgba(150,110,64,0.95)";
      g.lineWidth = 1.5 + rnd() * 3;
      g.beginPath();
      g.moveTo(x, cy);
      g.lineTo(x + (rnd() - 0.5) * R * 0.15, cy + side * len);
      g.stroke();
    }
    jagged(g, cx, cy, R * 0.2, 0.35, 12, rnd);
    g.fillStyle = "rgba(16,10,6,1)";
    g.fill();
  });
  // Soil and grass: a dark pock, clods thrown round it.
  cell("soil", (cx, cy, R) => {
    for (let k = 0; k < 60; k++) {
      const a = rnd() * Math.PI * 2;
      const d = R * (0.3 + rnd() * 0.55);
      g.fillStyle = `rgba(${50 + rnd() * 30},${38 + rnd() * 20},${24 + rnd() * 12},${0.5 + rnd() * 0.4})`;
      g.beginPath();
      g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1 + rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    const pit = g.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 0.4);
    pit.addColorStop(0, "rgba(16,12,8,1)");
    pit.addColorStop(0.6, "rgba(40,30,18,0.85)");
    pit.addColorStop(1, "rgba(60,46,28,0)");
    g.fillStyle = pit;
    jagged(g, cx, cy, R * 0.4, 0.25, 16, rnd);
    g.fill();
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

/** A blast's soot: a burnt star, blackest at its heart, streaks thrown out. */
function scorchTexture(S: number): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const rnd = rng(5150);
  const cx = S / 2;
  const R = S / 2;
  for (let k = 0; k < 46; k++) {
    const a = rnd() * Math.PI * 2;
    const len = R * (0.55 + rnd() * 0.42);
    const w = 0.05 + rnd() * 0.12;
    const grad = g.createLinearGradient(cx, cx, cx + Math.cos(a) * len, cx + Math.sin(a) * len);
    grad.addColorStop(0, "rgba(10,8,6,0.75)");
    grad.addColorStop(1, "rgba(10,8,6,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx, cx);
    g.lineTo(cx + Math.cos(a - w) * len, cx + Math.sin(a - w) * len);
    g.lineTo(cx + Math.cos(a + w) * len, cx + Math.sin(a + w) * len);
    g.closePath();
    g.fill();
  }
  const core = g.createRadialGradient(cx, cx, 0, cx, cx, R * 0.6);
  core.addColorStop(0, "rgba(6,5,4,0.95)");
  core.addColorStop(0.55, "rgba(14,11,8,0.75)");
  core.addColorStop(1, "rgba(20,16,12,0)");
  g.fillStyle = core;
  g.fillRect(0, 0, S, S);
  // Ash: pale flecks in the black.
  for (let k = 0; k < 220; k++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * R * 0.5;
    g.fillStyle = `rgba(150,140,128,${0.15 + rnd() * 0.25})`;
    g.fillRect(cx + Math.cos(a) * d, cx + Math.sin(a) * d, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

/** Lambert (lit like the wall round it), soft-edged, drawn over the surface without fighting it. */
function markMaterial(map: CanvasTexture, atlas: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  if (atlas) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 aCell;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = (vMapUv + aCell) * 0.5;");
    };
    m.customProgramCacheKey = () => "bullet-holes";
  }
  return m;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _spin = new Quaternion();
const _p = new Vector3();
const _n = new Vector3();
const _s = new Vector3();
const _z = new Vector3(0, 0, 1);
const _t1 = new Vector3();
const _t2 = new Vector3();
const _axis = new Vector3(0.6, 0.8, 0).normalize();
const _c = new Color();
const ZERO = new Matrix4().makeScale(0, 0, 0);
const _hit: RayHit = { solid: -1, nx: 0, ny: 1, nz: 0 };

interface Chip {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  s: number;
  spin: number;
  col: number;
}

/** A ring of instanced quads: the newest `n` marks, the oldest giving way. */
class Ring {
  readonly mesh: InstancedMesh;
  private next = 0;
  private used = 0;
  readonly cell: InstancedBufferAttribute | null;

  constructor(
    mat: MeshLambertMaterial,
    readonly max: number,
    atlas: boolean,
  ) {
    const geo = new PlaneGeometry(1, 1);
    this.cell = atlas ? new InstancedBufferAttribute(new Float32Array(max * 2), 2) : null;
    if (this.cell) geo.setAttribute("aCell", this.cell);
    this.mesh = new InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cell?.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** A mark at p, facing n, `size` across, turned `turn` in its plane; its atlas cell (u, v). */
  put(p: Vector3, n: Vector3, size: number, turn: number, u = 0, v = 0): void {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.used = Math.min(this.max, this.used + 1);
    _q.setFromUnitVectors(_z, n).multiply(_spin.setFromAxisAngle(_z, turn));
    this.mesh.setMatrixAt(i, _m.compose(p, _q, _s.set(size, size, 1)));
    // Only this instance goes up (three.js clears the ranges once it has sent them).
    const im = this.mesh.instanceMatrix;
    im.addUpdateRange(i * 16, 16);
    im.needsUpdate = true;
    if (this.cell) {
      this.cell.setXY(i, u, v);
      this.cell.addUpdateRange(i * 2, 2);
      this.cell.needsUpdate = true;
    }
    this.mesh.count = this.used;
    this.mesh.visible = true;
  }
}

export class BulletMarks {
  private readonly holes: Ring;
  private readonly scorch: Ring;
  private readonly chips: InstancedMesh;
  private readonly chipList: Chip[] = [];
  private readonly rnd = rng(77);

  constructor(
    tier: Tier,
    private readonly group: Group,
  ) {
    const S = tier >= 2 ? 128 : 64;
    this.holes = new Ring(markMaterial(holeAtlas(S), true), HOLES[tier], true);
    this.scorch = new Ring(markMaterial(scorchTexture(tier >= 2 ? 256 : 128), false), SCORCH[tier], false);
    const chip = new BoxGeometry(1, 1, 1);
    this.chips = new InstancedMesh(chip, new MeshLambertMaterial({ side: DoubleSide }), CHIPS);
    this.chips.instanceMatrix.setUsage(DynamicDrawUsage);
    this.chips.setColorAt(0, _c.set(0xffffff));
    this.chips.count = 0;
    this.chips.frustumCulled = false;
    this.chips.visible = false;
    group.add(this.holes.mesh, this.scorch.mesh, this.chips);
  }

  /**
   * A round struck near (x, y, z), flying along (dx, dy, dz) (unit): finds the face it met (a short ray back
   * along its path) and marks it. `spread` scatters a shotgun's extra pellets (that many more holes). Returns
   * the mark's kind (null: nothing to mark: water, or nothing there).
   */
  strike(space: Space, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread = 0): MarkKind | null {
    const back = 0.7;
    const d = space.ray(x - dx * back, y - dy * back, z - dz * back, dx, dy, dz, back * 2, _hit);
    if (d >= back * 2) return null;
    const px = x - dx * back + dx * d;
    const py = y - dy * back + dy * d;
    const pz = z - dz * back + dz * d;
    const surface = _hit.solid >= 0 ? space.solids[_hit.solid].surface : space.surfaceAt(px, pz, py + 0.05);
    const kind = markFor(surface);
    if (!kind) return null;
    _n.set(_hit.nx, _hit.ny, _hit.nz);
    const [u, v] = CELL[kind];
    const [a, b] = SIZE[kind];
    const r = this.rnd;
    // The face's own axes (for a shotgun's extra pellets, landing round the first in its plane).
    _t1.set(0, 1, 0);
    if (Math.abs(_n.y) > 0.9) _t1.set(1, 0, 0);
    _t1.cross(_n).normalize();
    _t2.crossVectors(_n, _t1);
    for (let k = 0; k <= spread; k++) {
      const sx = k ? (r() - 0.5) * 0.7 : 0;
      const sy = k ? (r() - 0.5) * 0.7 : 0;
      _p.set(px, py, pz).addScaledVector(_t1, sx).addScaledVector(_t2, sy).addScaledVector(_n, 0.006);
      this.holes.put(_p, _n, a + r() * (b - a), r() * Math.PI * 2, u, v);
    }
    const [col, count] = CHIP[kind];
    for (let k = 0; k < count && this.chipList.length < CHIPS; k++) {
      const sp = 1.6 + r() * 2.4;
      this.chipList.push({
        x: px + _n.x * 0.03,
        y: py + _n.y * 0.03,
        z: pz + _n.z * 0.03,
        vx: (_n.x + (r() - 0.5) * 1.2) * sp,
        vy: (_n.y + 0.4 + r() * 0.8) * sp,
        vz: (_n.z + (r() - 0.5) * 1.2) * sp,
        t: 0.45 + r() * 0.35,
        s: 0.012 + r() * 0.022,
        spin: r() * 6,
        col: _c.set(col).multiplyScalar(0.8 + r() * 0.4).getHex(),
      });
    }
    return kind;
  }

  /** A blast's burn on the ground under (x, y, z), `r` m across its middle. */
  burn(x: number, y: number, z: number, r: number): void {
    this.scorch.put(_p.set(x, y + 0.012, z), _n.set(0, 1, 0), r * (1.8 + this.rnd() * 0.5), this.rnd() * Math.PI * 2);
  }

  update(dt: number): void {
    const list = this.chipList;
    if (!list.length && !this.chips.visible) return;
    let n = 0;
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      c.t -= dt;
      if (c.t <= 0 || c.y < -0.05) continue;
      c.vy -= 9.8 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.spin += dt * 14;
      _q.setFromAxisAngle(_axis, c.spin);
      this.chips.setMatrixAt(n, _m.compose(_p.set(c.x, c.y, c.z), _q, _s.setScalar(c.s)));
      this.chips.setColorAt(n, _c.setHex(c.col));
      list[n++] = c;
    }
    list.length = n;
    for (let k = n; k < this.chips.count; k++) this.chips.setMatrixAt(k, ZERO);
    this.chips.count = n;
    this.chips.visible = n > 0;
    this.chips.instanceMatrix.needsUpdate = true;
    if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.holes.mesh, this.scorch.mesh, this.chips]) {
      this.group.remove(m);
      m.geometry.dispose();
      const mat = m.material as MeshLambertMaterial;
      mat.map?.dispose();
      mat.dispose();
      m.dispose();
    }
  }
}
