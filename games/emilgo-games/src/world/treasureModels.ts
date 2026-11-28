// v8 (B4): the four treasures in play as real objects, and the HUD line-up's
// sprites rendered from the same models.
//
//   gold bar, silver bar  a cast ingot: a frustum with chamfered edges and a
//                         stamped plaque on top, polished metal
//   diamond               a round brilliant: a 16-sided girdle, the table,
//                         8 star and 16 upper girdle facets on the crown,
//                         16 lower girdle facets and 8 mains to the culet
//   emerald               an emerald cut: a rectangle with cut corners,
//                         three steps up to the table, three down to the keel
//
// Built in code from the cuts' real proportions (no download, no licence, a
// few hundred triangles each, flat-shaded so every facet catches the light
// on its own). Each face of a gem gets a slightly different tint, so turning
// it flashes "fire" without a refraction shader.
//
// The sprites: every kind drawn once at SPRITE_FRAMES angles into one sheet
// (a small WebGL canvas made and thrown away once per page), which the HUD's
// line-up steps through with CSS when a treasure is found (it spins and
// glints). No WebGL: null, and the line-up keeps its SVG icons.

import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  type Material,
  Mesh,
  MeshPhongMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";

import type { TreasureKind } from "../config";

/** The kinds built here (the four of the hunt). The rest keep their v7 models. */
export const REAL_KINDS: readonly TreasureKind[] = ["diamond", "gold", "silver", "emerald"];

export function isReal(k: TreasureKind): boolean {
  return (REAL_KINDS as readonly string[]).includes(k);
}

type V = [number, number, number];

/** Flat-shaded triangles with a colour per face (each triangle's three vertices). */
class Tris {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  tri(a: V, b: V, c: V, colour: Color): void {
    this.pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.col.push(colour.r, colour.g, colour.b);
  }
  /** A quad a-b-c-d, wound the same way as tri. */
  quad(a: V, b: V, c: V, d: V, colour: Color): void {
    this.tri(a, b, c, colour);
    this.tri(a, c, d, colour);
  }
  /** The triangles as one geometry; `flip` turns every one round (for shapes listed inside out). */
  geometry(flip = false): BufferGeometry {
    if (flip) {
      for (let i = 0; i < this.pos.length; i += 9) for (let j = 0; j < 3; j++) [this.pos[i + 3 + j], this.pos[i + 6 + j]] = [this.pos[i + 6 + j], this.pos[i + 3 + j]];
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** A seeded tint near white for a gem's face: the "fire". */
function fire(seed: number, base: Color, amount: number): Color {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  const u = s - Math.floor(s);
  const hue = [0xffffff, 0xcfe6ff, 0xffe0f0, 0xfff2c4, 0xd8ffe8, 0xffffff][Math.floor(u * 6)];
  return base.clone().lerp(new Color(hue), amount * (0.5 + u * 0.5));
}

const ring = (n: number, r: number, y: number, off = 0): V[] =>
  Array.from({ length: n }, (_, k) => {
    const a = off + (k / n) * Math.PI * 2;
    return [Math.cos(a) * r, y, Math.sin(a) * r] as V;
  });

/** A round brilliant, `r` the girdle's radius, resting on its culet at y 0 (it's turned upright as it rises). */
function brilliant(r: number): BufferGeometry {
  const t = new Tris();
  const base = new Color(0xa9c8e0);
  const pav = r * 0.86; // pavilion depth (43% of the diameter)
  const gird = r * 0.06;
  const crown = r * 0.32; // crown height (16%)
  const yb = pav;
  const yg = pav + gird;
  const yt = yg + crown;
  const table = ring(8, r * 0.54, yt, 0);
  const gTop = ring(16, r, yg, -Math.PI / 8);
  const gBot = ring(16, r, yb, -Math.PI / 8);
  const mids = ring(8, r * 0.5, yb * 0.42, 0);
  const culet: V = [0, 0, 0];
  let f = 0;
  // The table.
  for (let k = 1; k < 7; k++) t.tri(table[0], table[k + 1], table[k], fire(f++, base, 0.25));
  for (let k = 0; k < 8; k++) {
    const k1 = (k + 1) % 8;
    // A star facet: two table corners and the girdle point between them.
    t.tri(table[k], table[k1], gTop[(2 * k + 2) % 16], fire(f++, base, 0.6));
    // Two upper girdle facets: a table corner and the two girdle edges under it.
    t.tri(table[k], gTop[(2 * k + 1) % 16], gTop[2 * k], fire(f++, base, 0.7));
    t.tri(table[k], gTop[(2 * k + 2) % 16], gTop[(2 * k + 1) % 16], fire(f++, base, 0.7));
  }
  // The girdle: a thin band.
  for (let j = 0; j < 16; j++) {
    const j1 = (j + 1) % 16;
    t.quad(gBot[j], gTop[j], gTop[j1], gBot[j1], base.clone().multiplyScalar(0.8));
  }
  // The pavilion: lower girdle facets down to the mains, the mains to the culet.
  for (let k = 0; k < 8; k++) {
    const k1 = (k + 1) % 8;
    t.tri(mids[k], gBot[2 * k], gBot[(2 * k + 1) % 16], fire(f++, base, 0.8));
    t.tri(mids[k], gBot[(2 * k + 1) % 16], gBot[(2 * k + 2) % 16], fire(f++, base, 0.8));
    t.tri(mids[k], gBot[(2 * k + 2) % 16], mids[k1], fire(f++, base, 0.5));
    t.tri(culet, mids[k], mids[k1], fire(f++, base, 0.5));
  }
  return t.geometry();
}

/** An emerald cut: `w` long (x), `d` wide (z), resting on its keel at y 0. */
function emeraldCut(w: number, d: number): BufferGeometry {
  const t = new Tris();
  const base = new Color(0x0f9e57);
  // A rectangle with its corners cut (c of each side), scaled about the middle.
  const outline = (s: number, y: number, keel = 1): V[] => {
    const hx = (w / 2) * s;
    const hz = (d / 2) * s * keel;
    const c = Math.min(hx, hz) * 0.32;
    return [
      [hx - c, y, hz], [-hx + c, y, hz], [-hx, y, hz - c], [-hx, y, -hz + c],
      [-hx + c, y, -hz], [hx - c, y, -hz], [hx, y, -hz + c], [hx, y, hz - c],
    ];
  };
  const h = d * 0.62;
  const yg = h * 0.62;
  // Down from the girdle: three steps to a keel (the last ring nearly a line).
  const rings: V[][] = [
    outline(0.55, 0.0, 0.12),
    outline(0.78, yg * 0.45, 0.6),
    outline(0.93, yg * 0.8),
    outline(1, yg),
    outline(1, yg + h * 0.04),
    // Up to the table: three steps.
    outline(0.92, yg + h * 0.16),
    outline(0.84, yg + h * 0.28),
    outline(0.74, yg + h * 0.38),
  ];
  let f = 0;
  for (let r = 0; r + 1 < rings.length; r++) {
    const a = rings[r];
    const b = rings[r + 1];
    for (let k = 0; k < 8; k++) {
      const k1 = (k + 1) % 8;
      t.quad(a[k], a[k1], b[k1], b[k], fire(f++, base, r === 3 ? 0.1 : 0.45));
    }
  }
  // The table on top, the keel's sliver underneath.
  const top = rings[rings.length - 1];
  for (let k = 1; k < 7; k++) t.tri(top[0], top[k], top[k + 1], fire(f++, base, 0.3));
  const bot = rings[0];
  for (let k = 1; k < 7; k++) t.tri(bot[0], bot[k + 1], bot[k], base);
  return t.geometry(true);
}

/** A cast bar: `w` long, `d` deep, `h` high; the top smaller than the base; chamfered; a plaque stamped on top. */
function ingot(w: number, d: number, h: number, colour: number): BufferGeometry {
  const t = new Tris();
  const base = new Color(colour);
  const lit = base.clone().lerp(new Color(0xffffff), 0.18);
  const shade = base.clone().multiplyScalar(0.82);
  const ch = h * 0.18; // the chamfer
  const tw = w * 0.84;
  const td = d * 0.74;
  // Four rings: the base, the base's chamfer, the top's chamfer, the top.
  const rect = (hx: number, hz: number, y: number, c: number): V[] => [
    [hx - c, y, hz], [-hx + c, y, hz], [-hx, y, hz - c], [-hx, y, -hz + c],
    [-hx + c, y, -hz], [hx - c, y, -hz], [hx, y, -hz + c], [hx, y, hz - c],
  ];
  const r0 = rect(w / 2 - ch * 0.4, d / 2 - ch * 0.4, 0, ch * 0.6);
  const r1 = rect(w / 2, d / 2, ch, ch * 0.6);
  const r2 = rect(tw / 2, td / 2, h - ch, ch * 0.6);
  const r3 = rect(tw / 2 - ch * 0.5, td / 2 - ch * 0.5, h, ch * 0.6);
  const band = (a: V[], b: V[], c: Color) => {
    for (let k = 0; k < 8; k++) {
      const k1 = (k + 1) % 8;
      t.quad(a[k], a[k1], b[k1], b[k], k % 2 ? c.clone().multiplyScalar(0.92) : c);
    }
  };
  band(r0, r1, shade);
  band(r1, r2, base);
  band(r2, r3, lit);
  for (let k = 1; k < 7; k++) t.tri(r3[0], r3[k], r3[k + 1], lit);
  for (let k = 1; k < 7; k++) t.tri(r0[0], r0[k + 1], r0[k], shade);
  // The plaque: a shallow raised panel with a darker stamped bar across it (the assay mark).
  const px = tw * 0.32;
  const pz = td * 0.28;
  const y0 = h;
  const y1 = h + h * 0.05;
  const plaque = rect(px, pz, y1, 0);
  const foot = rect(px, pz, y0, 0);
  band(foot, plaque, lit.clone().multiplyScalar(0.95));
  for (let k = 1; k < 7; k++) t.tri(plaque[0], plaque[k], plaque[k + 1], lit);
  const sx = px * 0.7;
  const sz = pz * 0.18;
  const ys = y1 + 0.0006;
  const stamp = base.clone().multiplyScalar(0.55);
  t.quad([sx, ys, sz], [-sx, ys, sz], [-sx, ys, -sz], [sx, ys, -sz], stamp);
  t.quad([sx * 0.6, ys, pz * 0.62], [-sx * 0.6, ys, pz * 0.62], [-sx * 0.6, ys, pz * 0.42], [sx * 0.6, ys, pz * 0.42], stamp);
  t.quad([sx * 0.6, ys, -pz * 0.42], [-sx * 0.6, ys, -pz * 0.42], [-sx * 0.6, ys, -pz * 0.62], [sx * 0.6, ys, -pz * 0.62], stamp);
  return t.geometry(true);
}

/** A treasure's model, about 0.3 m across, resting on y 0. */
export function treasureGeometry(k: TreasureKind): BufferGeometry | null {
  switch (k) {
    case "diamond": return brilliant(0.14);
    case "emerald": return emeraldCut(0.27, 0.19);
    case "gold": return ingot(0.28, 0.13, 0.07, 0xf2b52c);
    case "silver": return ingot(0.28, 0.13, 0.07, 0xd4d9de);
    default: return null;
  }
}

/** Polished: hard highlights that flash as it turns; a little of its own light so it reads in shade. */
export function treasureMaterial(k: TreasureKind): Material {
  switch (k) {
    case "diamond":
      return new MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0xffffff, shininess: 160, emissive: 0x1c3044 });
    case "emerald":
      return new MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0xd8ffe8, shininess: 120, emissive: 0x06401c });
    case "gold":
      return new MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0xffe08a, shininess: 90, emissive: 0x5a3600 });
    default:
      return new MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0xffffff, shininess: 100, emissive: 0x30353a });
  }
}

/** Frames per kind in the sprite sheet (a full turn). */
export const SPRITE_FRAMES = 12;
/** Pixels per frame (drawn at twice the HUD's size, for sharp screens). */
export const SPRITE_PX = 64;

export interface TreasureSheet {
  /** A PNG data URL: SPRITE_FRAMES columns, one row per kind in REAL_KINDS order. */
  url: string;
  row: Record<string, number>;
}

let sheet: TreasureSheet | null | undefined;

/** The line-up's sprite sheet, rendered once per page (null without WebGL). */
export function treasureSheet(): TreasureSheet | null {
  if (sheet !== undefined) return sheet;
  sheet = null;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_FRAMES * SPRITE_PX;
  canvas.height = REAL_KINDS.length * SPRITE_PX;
  let r: WebGLRenderer | null = null;
  try {
    const rr = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
    r = rr;
    rr.setPixelRatio(1);
    rr.setSize(canvas.width, canvas.height, false);
    rr.setClearColor(0x000000, 0);
    rr.setScissorTest(true);
    const scene = new Scene();
    scene.add(new AmbientLight(0xffffff, 0.9));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(1.2, 2, 2);
    const rim = new DirectionalLight(0xcfe6ff, 1.2);
    rim.position.set(-2, 1, -1);
    scene.add(key, rim);
    const cam = new PerspectiveCamera(30, 1, 0.05, 10);
    const row: Record<string, number> = {};
    REAL_KINDS.forEach((k, i) => {
      row[k] = i;
      const geo = treasureGeometry(k)!;
      const mesh = new Mesh(geo, treasureMaterial(k));
      geo.computeBoundingSphere();
      const bs = geo.boundingSphere!;
      mesh.position.set(-bs.center.x, -bs.center.y, -bs.center.z);
      const pivot = new Scene();
      pivot.add(mesh);
      scene.add(pivot);
      // Seen a little from above, filling the frame.
      const dist = (bs.radius / Math.sin((cam.fov * Math.PI) / 360)) * 1.02;
      cam.position.set(0, dist * 0.42, dist * 0.91);
      cam.lookAt(0, 0, 0);
      for (let f = 0; f < SPRITE_FRAMES; f++) {
        pivot.rotation.set(k === "gold" || k === "silver" ? 0.1 : k === "diamond" ? -0.05 : 0.18, (f / SPRITE_FRAMES) * Math.PI * 2 + 0.5, 0);
        const x = f * SPRITE_PX;
        const y = canvas.height - (i + 1) * SPRITE_PX;
        rr.setViewport(x, y, SPRITE_PX, SPRITE_PX);
        rr.setScissor(x, y, SPRITE_PX, SPRITE_PX);
        rr.render(scene, cam);
      }
      scene.remove(pivot);
      geo.dispose();
      (mesh.material as Material).dispose();
    });
    sheet = { url: canvas.toDataURL("image/png"), row };
  } catch {
    sheet = null;
  } finally {
    if (r) {
      r.dispose();
      r.forceContextLoss();
    }
  }
  return sheet;
}
