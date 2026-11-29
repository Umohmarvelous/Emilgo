// Dev only (concept renders): ÀṢẸ, the African warrior mythic operator.
// Built on the game's scanned body like the tactical operator (gear.ts):
// a woven obsidian suit with gold embroidery that lights up (glyph bands +
// energy veins, all in the bind pose so nothing swims), obsidian plates with
// gold engravings, a leopard-spirit mask under a hood, royal neck rings,
// a hide war-skirt, a leopard-pelt cape over the left shoulder, the spear
// Ọ̀kọ̀ Ògún and the àdá blade on the back, and the aura (embers, dark flames,
// the glyph circle). Five evolution levels, four colour cores.

import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  RepeatWrapping,
  Scene,
  Shape,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { Human } from "../../../src/world/human";
import type { BoneName } from "../../../src/world/human/skeleton";
import { cleanLook } from "../../../src/world/human/wardrobe";
import { boot, horn, put, rotX, rotY, rotZ, then, wrapPlate, type ArmourMats } from "./armour";
import { grip, headOf, measure, mesh, rbox, reach, ride, shellAt, torsoBand, useHuman, type Fit } from "./gear";
import { canvas, fbm, filigreeNormal, normalFrom, paint, reseed, rnd, scratches, tex } from "./tex";

export type Core = "gold" | "crimson" | "indigo" | "violet";
export type Level = 1 | 2 | 3 | 4 | 5;

export const CORES: Record<Core, { glow: number; hot: number; name: string }> = {
  gold: { glow: 0xff9a18, hot: 0xfff1c4, name: "Ògún Gold" },
  crimson: { glow: 0xff2410, hot: 0xffc8a8, name: "Ṣàngó Crimson" },
  indigo: { glow: 0x2f7dff, hot: 0xcfe6ff, name: "Yemọja Indigo" },
  violet: { glow: 0xa83cff, hot: 0xeed4ff, name: "Ọya Violet" },
};

/** Glow strength per level: engravings, veins, eyes. */
const GLYPH_K = [0, 0.0, 0.9, 1.6, 2.0, 2.6];
const VEIN_K = [0, 0, 0, 0.5, 0.8, 1.1];
const EYE_K = [0, 1.2, 2.5, 5, 6, 8];

// ── Textures ─────────────────────────────────────────────────────────────────

const cache = new Map<string, unknown>();
function once<T>(k: string, make: () => T): T {
  if (!cache.has(k)) cache.set(k, make());
  return cache.get(k) as T;
}

/** A tile of glyphs (white lines on black): chevrons, eye-diamonds, sun wheels, Nsibidi-like crossings, spirals. Tiles seamlessly. */
function glyphCanvas(): HTMLCanvasElement {
  return once("glyphC", () => {
    const S = 512;
    const N = 4;
    const cs = S / N;
    const [c, g] = canvas(S);
    g.fillStyle = "#000";
    g.fillRect(0, 0, S, S);
    g.strokeStyle = "#fff";
    g.fillStyle = "#fff";
    g.lineCap = "round";
    g.lineJoin = "round";
    reseed(11);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x0 = i * cs;
        const y0 = j * cs;
        const cx = x0 + cs / 2;
        const cy = y0 + cs / 2;
        g.lineWidth = 5;
        // Lattice (tiles).
        g.globalAlpha = 0.85;
        g.strokeRect(x0 + 3, y0 + 3, cs - 6, cs - 6);
        g.globalAlpha = 1;
        const k = (i * 3 + j * 5 + (i * j)) % 6;
        g.beginPath();
        if (k === 0) {
          for (let r = 0; r < 4; r++) {
            const yy = y0 + 22 + r * 24;
            g.moveTo(x0 + 14, yy + 12);
            g.lineTo(cx, yy - 4);
            g.lineTo(x0 + cs - 14, yy + 12);
          }
        } else if (k === 1) {
          g.moveTo(cx, y0 + 14);
          g.lineTo(x0 + cs - 14, cy);
          g.lineTo(cx, y0 + cs - 14);
          g.lineTo(x0 + 14, cy);
          g.closePath();
          g.moveTo(cx, y0 + 38);
          g.lineTo(x0 + cs - 38, cy);
          g.lineTo(cx, y0 + cs - 38);
          g.lineTo(x0 + 38, cy);
          g.closePath();
          g.stroke();
          g.beginPath();
          g.arc(cx, cy, 7, 0, Math.PI * 2);
          g.fill();
          g.beginPath();
        } else if (k === 2) {
          g.arc(cx, cy, 44, 0, Math.PI * 2);
          g.moveTo(cx + 26, cy);
          g.arc(cx, cy, 26, 0, Math.PI * 2);
          for (let a = 0; a < 8; a++) {
            const t = (a / 8) * Math.PI * 2;
            g.moveTo(cx + Math.cos(t) * 48, cy + Math.sin(t) * 48);
            g.lineTo(cx + Math.cos(t) * 58, cy + Math.sin(t) * 58);
          }
        } else if (k === 3) {
          g.moveTo(x0 + 18, y0 + 18);
          g.lineTo(x0 + cs - 18, y0 + cs - 18);
          g.moveTo(x0 + cs - 18, y0 + 18);
          g.lineTo(x0 + 18, y0 + cs - 18);
          g.moveTo(cx - 30, cy - 10);
          g.arc(cx, cy - 10, 30, Math.PI, 0);
          g.moveTo(cx + 30, cy + 10);
          g.arc(cx, cy + 10, 30, 0, Math.PI);
        } else if (k === 4) {
          for (let t = 0; t < 26; t += 0.2) {
            const r = 3 + t * 2.1;
            const px = cx + Math.cos(t) * r;
            const py = cy + Math.sin(t) * r;
            if (t === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
        } else {
          for (let r = 0; r < 3; r++) {
            const yy = y0 + 28 + r * 34;
            for (let q = 0; q < 4; q++) {
              const xx = x0 + 16 + q * 24;
              g.moveTo(xx, yy + 14);
              g.lineTo(xx + 12, yy - 6);
              g.lineTo(xx + 24, yy + 14);
            }
          }
        }
        g.stroke();
      }
    return c;
  });
}

const glyphTex = (repeat = 1) =>
  once(`glyph:${repeat}`, () => {
    const t = new CanvasTexture(glyphCanvas());
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    return t;
  });

function glyphData(): Uint8ClampedArray {
  return once("glyphD", () => glyphCanvas().getContext("2d")!.getImageData(0, 0, 512, 512).data);
}
const glyphAt = (u: number, v: number) => {
  const d = glyphData();
  const x = Math.floor(((u % 1) + 1) % 1 * 511);
  const y = Math.floor(((v % 1) + 1) % 1 * 511);
  return d[(y * 512 + x) * 4] / 255;
};

/** Obsidian with brass-filled engravings (albedo). */
function obsidianAlbedo(): HTMLCanvasElement {
  return once("obsA", () =>
    paint(512, 512, (u, v) => {
      const n = fbm(u * 6, v * 6, 4, 6) * 0.5 + 0.5;
      const gl = glyphAt(u, v);
      const base = [20 + n * 10, 19 + n * 9, 23 + n * 9];
      const brass = [150, 108, 46];
      return [base[0] + (brass[0] - base[0]) * gl, base[1] + (brass[1] - base[1]) * gl, base[2] + (brass[2] - base[2]) * gl];
    }),
  );
}

/** Energy veins: thin ridged lines, tileable. */
function veinCanvas(): HTMLCanvasElement {
  return once("veins", () =>
    paint(512, 512, (u, v) => {
      const w = fbm(u * 2, v * 2, 2, 2) * 0.7;
      const n = fbm(u * 4 + w, v * 4 - w, 4, 4);
      const k = Math.pow(Math.max(0, 1 - Math.abs(n) / 0.03), 2.2);
      const g = k * 255;
      return [g, g, g];
    }),
  );
}

/** Leopard pelt: gold-tan fur, rosettes, a darker spine. */
function peltCanvas(): HTMLCanvasElement {
  return once("pelt", () => {
    const W = 512;
    const H = 1024;
    const base = paint(W, H, (u, v) => {
      const n = fbm(u * 30, v * 60, 3, 30) * 0.5 + 0.5;
      const spine = Math.exp(-Math.pow((u - 0.5) / 0.18, 2)) * 0.25;
      const t = 1 - spine;
      return [(132 + n * 34) * t, (80 + n * 24) * t, (30 + n * 14) * t];
    });
    const g = base.getContext("2d")!;
    reseed(5);
    const cols = 7;
    const rows = 13;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const cx = ((i + 0.5 + (j % 2) * 0.5 + (rnd() - 0.5) * 0.5) / cols) * W;
        const cy = ((j + 0.5 + (rnd() - 0.5) * 0.4) / rows) * H;
        const R = 20 + rnd() * 10;
        g.fillStyle = "rgba(120,66,22,0.55)";
        g.beginPath();
        g.ellipse(cx, cy, R * 0.7, R * 0.6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#130d08";
        const n = 5 + Math.floor(rnd() * 3);
        for (let k = 0; k < n; k++) {
          if (rnd() < 0.15) continue;
          const a = (k / n) * Math.PI * 2 + rnd() * 0.4;
          g.beginPath();
          g.ellipse(cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.9, 5 + rnd() * 5, 4 + rnd() * 3, a, 0, Math.PI * 2);
          g.fill();
        }
        if (rnd() < 0.6) {
          g.beginPath();
          g.arc(cx + (rnd() - 0.5) * 70, cy + (rnd() - 0.5) * 50, 3 + rnd() * 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    return base;
  });
}

/** Torn edge for hide (alpha): ragged bottom, a few rips. */
function tornAlpha(): HTMLCanvasElement {
  return once("tornA", () =>
    paint(256, 512, (u, v) => {
      const edge = 0.84 + fbm(u * 7, 0.5, 4, 7) * 0.16 + (Math.abs(u - 0.5) > 0.42 ? -0.06 : 0);
      const tooth = Math.abs(((u * 9) % 1) - 0.5) * 0.08;
      const hole = fbm(u * 8 + 3, v * 8, 3, 8) > 0.44 && v > 0.55;
      const a = v < edge - tooth && !hole ? 255 : 0;
      return [a, a, a];
    }),
  );
}

/** Kente-style woven band: gold, black and the core colour in blocks. */
function kenteCanvas(core: number): HTMLCanvasElement {
  return once(`kente:${core}`, () => {
    const c = new Color(core);
    const cc = [c.r * 255, c.g * 255, c.b * 255];
    return paint(512, 64, (u, v) => {
      const blk = Math.floor(u * 16);
      const yy = Math.floor(v * 8);
      const weft = (Math.floor(u * 256) + Math.floor(v * 64)) % 2 ? 0.88 : 1;
      let col = [196, 150, 52];
      if (yy === 0 || yy === 7) col = [16, 14, 12];
      else if (blk % 2 === 0) col = (yy === 3 || yy === 4) ? cc : [18, 16, 14];
      else if ((yy + blk) % 3 === 0) col = [16, 14, 12];
      return [col[0] * weft, col[1] * weft, col[2] * weft];
    });
  });
}

/** Soft radial sprite. */
export function softDot(): CanvasTexture {
  return once("dot", () => {
    const [c, g] = canvas(128);
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.55)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return new CanvasTexture(c);
  });
}

/** A flame tongue (tall teardrop). */
function flameTex(): CanvasTexture {
  return once("flame", () => {
    const c = paint(128, 256, (u, v) => {
      const y = 1 - v;
      const w = 0.42 * Math.pow(Math.sin(Math.min(1, y * 1.15) * Math.PI) , 0.8) * (1 - y * 0.55) + 0.001;
      const d = Math.abs(u - 0.5 + Math.sin(y * 7) * 0.04 * y) / w;
      const n = fbm(u * 4, v * 6, 3, 4) * 0.5 + 0.5;
      const a = Math.max(0, 1 - d) * Math.min(1, y * 6) * (0.6 + n * 0.6);
      const k = Math.min(255, a * 255);
      return [k, k, k];
    });
    return new CanvasTexture(c);
  });
}

/** The glyph circle on the ground. */
function circleTex(): CanvasTexture {
  return once("circle", () => {
    const S = 1024;
    const [c, g] = canvas(S);
    g.fillStyle = "#000";
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.strokeStyle = "#fff";
    g.fillStyle = "#fff";
    g.lineCap = "round";
    for (const [r, w] of [[490, 6], [470, 3], [360, 5], [340, 2], [150, 4]] as const) {
      g.lineWidth = w;
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();
    }
    // Glyphs round the ring, from the tile.
    const src = glyphCanvas();
    const n = 18;
    for (let i = 0; i < n; i++) {
      g.save();
      g.rotate((i / n) * Math.PI * 2);
      g.drawImage(src, (i % 4) * 128, ((i >> 2) % 4) * 128, 128, 128, -50, -465, 100, 100);
      g.restore();
    }
    // Spokes and a star inside.
    g.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 160, Math.sin(a) * 160);
      g.lineTo(Math.cos(a) * 335, Math.sin(a) * 335);
      g.stroke();
    }
    g.beginPath();
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 ? 60 : 140;
      if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.stroke();
    // Fade the outer rim a little.
    return new CanvasTexture(c);
  });
}

/** A leopard paw print. */
function pawTex(): CanvasTexture {
  return once("paw", () => {
    const [c, g] = canvas(256);
    g.fillStyle = "#000";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#fff";
    g.beginPath();
    g.ellipse(128, 160, 52, 44, 0, 0, Math.PI * 2);
    g.fill();
    for (const [x, y] of [[62, 92], [102, 60], [154, 60], [194, 92]]) {
      g.beginPath();
      g.ellipse(x, y, 20, 26, 0, 0, Math.PI * 2);
      g.fill();
    }
    return new CanvasTexture(c);
  });
}

// ── Materials ────────────────────────────────────────────────────────────────

export interface MythMats extends ArmourMats {
  obsidian: MeshPhysicalMaterial;
  gold: MeshPhysicalMaterial;
  leather: MeshStandardMaterial;
  cloth: MeshStandardMaterial;
  hide: MeshStandardMaterial;
  kente: MeshStandardMaterial;
  shaft: MeshPhysicalMaterial;
  hot: MeshStandardMaterial;
  blade: MeshPhysicalMaterial;
}

export function mythMats(level: Level, core: Core): MythMats {
  const C = CORES[core];
  const gk = GLYPH_K[level];
  const rough = once("scr", () => tex(scratches(512, 120, 900), { srgb: false }));
  const obsidian = new MeshPhysicalMaterial({
    map: tex(obsidianAlbedo(), { repeat: 7 }),
    roughnessMap: rough,
    roughness: 0.6,
    metalness: 0.82,
    clearcoat: 0.55,
    clearcoatRoughness: 0.25,
    emissive: gk > 0 ? C.glow : 0x000000,
    emissiveMap: glyphTex(7),
    emissiveIntensity: gk * 0.18,
  });
  const fil = once("filN", () => tex(filigreeNormal(512, 6, 5), { srgb: false, repeat: 6 }));
  const gold = new MeshPhysicalMaterial({ color: level === 1 ? 0xa88440 : 0xd8a446, roughness: level === 1 ? 0.42 : 0.24, metalness: 1, normalMap: fil });
  const glow = new MeshStandardMaterial({ color: 0x050505, emissive: C.glow, emissiveIntensity: Math.max(1.0, gk * 1.4), roughness: 0.3 });
  const hot = new MeshStandardMaterial({ color: 0x050505, emissive: C.hot, emissiveIntensity: EYE_K[level], roughness: 0.3 });
  const dark = new MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.5, metalness: 0.6 });
  const leather = new MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.75, metalness: 0 });
  const cloth = new MeshStandardMaterial({ color: 0x0f0e10, roughness: 0.95, side: DoubleSide });
  const hide = new MeshStandardMaterial({ map: tex(peltCanvas()), alphaMap: tex(tornAlpha(), { srgb: false, clamp: true }), alphaTest: 0.5, roughness: 0.95, side: DoubleSide });
  const kente = new MeshStandardMaterial({ map: tex(kenteCanvas(C.glow), { repeat: [3, 1] }), roughness: 0.85, emissive: level >= 3 ? C.glow : 0, emissiveIntensity: level >= 3 ? 0.08 : 0 });
  const shaft = new MeshPhysicalMaterial({ color: 0x121014, roughness: 0.4, metalness: 0.6 });
  const blade = new MeshPhysicalMaterial({ color: 0x9a9fa8, roughness: 0.22, metalness: 1, emissive: level >= 3 ? C.glow : 0, emissiveIntensity: level >= 3 ? 0.35 : 0 });
  return { plate: obsidian, trim: gold, dark, glow, obsidian, gold, leather, cloth, hide, kente, shaft, hot, blade };
}

/** The body: woven obsidian Kevlar, gold embroidery bands that light up, energy veins at level 3+. */
function warriorSuit(h: Human, level: Level, core: Core): void {
  const old = h.mesh.material as MeshStandardMaterial;
  const weave = once("weaveH", () =>
    tex(
      paint(512, 512, (u, v) => {
        const x = u * 128;
        const y = v * 128;
        const over = (Math.floor(x) + Math.floor(y)) % 2 === 0;
        const wx = Math.sin((x % 1) * Math.PI);
        const wy = Math.sin((y % 1) * Math.PI);
        const hh = over ? wx * 0.7 + wy * 0.2 : wy * 0.7 + wx * 0.2;
        const g = hh * 255;
        return [g, g, g];
      }),
      { srgb: false },
    ),
  );
  const C = new Color(CORES[core].glow);
  const m = new MeshPhysicalMaterial({ map: old.map, vertexColors: true, roughness: 0.7, metalness: 0, sheen: 0.6, sheenRoughness: 0.5, sheenColor: 0x6a5a48 });
  m.onBeforeCompile = (s) => {
    s.uniforms.weaveMap = { value: weave };
    s.uniforms.glyphMap = { value: glyphTex(1) };
    s.uniforms.veinMap = { value: once("veinT", () => tex(veinCanvas(), { srgb: false })) };
    s.uniforms.coreCol = { value: new Vector3(C.r, C.g, C.b) };
    s.uniforms.glyphK = { value: GLYPH_K[level] * 0.3 };
    s.uniforms.veinK = { value: VEIN_K[level] };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nflat varying float vRegion; varying vec3 vBind; varying vec3 vBindN;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vBind = position; vBindN = objectNormal;
        float bi = skinIndex.x; float bw = skinWeight.x;
        if (skinWeight.y > bw) { bw = skinWeight.y; bi = skinIndex.y; }
        if (skinWeight.z > bw) { bw = skinWeight.z; bi = skinIndex.z; }
        if (skinWeight.w > bw) { bw = skinWeight.w; bi = skinIndex.w; }
        vRegion = bi;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        flat varying float vRegion; varying vec3 vBind; varying vec3 vBindN;
        uniform sampler2D weaveMap, glyphMap, veinMap; uniform vec3 coreCol; uniform float glyphK, veinK;
        float tri1(sampler2D t, vec3 p, vec3 n) {
          vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
          return texture2D(t, p.zy).r * w.x + texture2D(t, p.xz).r * w.y + texture2D(t, p.xy).r * w.z;
        }
        vec3 perturb2(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float fd) {
          vec3 sx = normalize(dFdx(surf_pos)); vec3 sy = normalize(dFdy(surf_pos));
          vec3 R1 = cross(sy, surf_norm); vec3 R2 = cross(surf_norm, sx);
          float det = dot(sx, R1) * fd;
          vec3 g = sign(det) * (dHdxy.x * R1 + dHdxy.y * R2);
          return normalize(abs(det) * surf_norm - g);
        }
        int regionOf() { return int(vRegion + 0.5); }
        bool isHead() { int r = regionOf(); return r == 5 || r >= 40; }
        bool isHand() { int r = regionOf(); return r == 12 || r == 13 || (r >= 20 && r <= 39); }
        float bandOf() {
          int r = regionOf();
          if (r == 10 || r == 11 || r == 16 || r == 17) return 1.0;
          if (r == 8 || r == 9) return step(0.5, fract(vBind.y * 6.0)) * 0.9;
          if (r == 14 || r == 15) return step(0.55, fract(vBind.y * 4.0));
          if (r == 2 || r == 3 || r == 1) return step(0.07, abs(vBind.x)) * step(0.6, fract(vBind.y * 5.0));
          return 0.0;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float gl = 0.0; float vn = 0.0;
        if (!isHead()) {
          gl = tri1(glyphMap, vBind * 5.0, vBindN) * bandOf();
          vn = tri1(veinMap, vBind * 1.6, vBindN);
          vec3 base = isHand() ? vec3(0.012, 0.010, 0.009) : vec3(0.016, 0.015, 0.018);
          diffuseColor.rgb = mix(base, vec3(0.42, 0.27, 0.08), gl * 0.65);
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        if (!isHead()) roughnessFactor = mix(isHand() ? 0.6 : 0.82, 0.3, gl);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        if (!isHead()) metalnessFactor = gl * 0.9;`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        if (!isHead()) {
          float hh = tri1(weaveMap, vBind * 6.0, vBindN);
          normal = perturb2(-vViewPosition, normal, vec2(dFdx(hh), dFdy(hh)) * 0.9, faceDirection);
        }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (!isHead()) totalEmissiveRadiance += coreCol * (gl * glyphK + vn * veinK * (0.4 + 0.6 * smoothstep(0.4, 1.4, vBind.y)));`,
      );
  };
  m.customProgramCacheKey = () => `asheSuit:${level}:${core}`;
  h.mesh.material = m;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

/** A point on a plate bent round Y (radius R) and X (dome D), plate centre at z0. */
function onPlate(x: number, y: number, R: number, D: number, z0: number): Vector3 {
  let px = x;
  let py = y;
  let pz = 0;
  if (R) {
    const a = x / R;
    px = R * Math.sin(a);
    pz = R * Math.cos(a) - R;
  }
  if (D) {
    const a = y / D;
    const rr = D + pz;
    py = rr * Math.sin(a);
    pz = rr * Math.cos(a) - D;
  }
  return new Vector3(px, py, pz + z0);
}

function almond(s: number, ey: number, w: number): [number, number][] {
  const pts: [number, number][] = [];
  const inner = 0.014;
  const outer = w;
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = inner + (outer - inner) * t;
    pts.push([s * x, ey - 0.002 + t * 0.016 - Math.sin(t * Math.PI) * 0.009]);
  }
  for (let i = n - 1; i >= 1; i--) {
    const t = i / n;
    const x = inner + (outer - inner) * t;
    pts.push([s * x, ey - 0.002 + t * 0.016 + Math.sin(t * Math.PI) * 0.011]);
  }
  return pts;
}

/** Hood over the head, the leopard-spirit mask in front, ears; moving parts and halo by level. */
function headGear(h: Human, fit: Fit, M: MythMats, level: Level): { eyes: Vector3[] } {
  const info = headOf(fit);
  const { c, r } = info;
  // Hood: a loose shell of cloth, roomier behind and above, hanging down the back.
  const shell = new SphereGeometry(1, 72, 48);
  const p = shell.attributes.position;
  const uv = shell.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i);
    const v = 1 - uv.getY(i);
    const phi = u * Math.PI * 2;
    const th = v * Math.PI;
    let k = shellAt(info, phi, th);
    const nx = -Math.cos(phi) * Math.sin(th);
    const ny = Math.cos(th);
    const nz = Math.sin(phi) * Math.sin(th);
    if (ny < -0.45) k = Math.max(k, 0.95);
    const back = Math.max(0, -nz);
    let x = nx * r.x * k;
    let y = ny * r.y * k;
    let z = nz * r.z * k;
    const len = Math.hypot(x, y, z);
    const grow = (len + 0.016 + back * 0.03 + Math.max(0, ny) * 0.018) / len;
    x *= grow * 1.04;
    y *= grow;
    z *= grow;
    // A peak over the brow, and the hood's tail falling down the back.
    if (ny > 0.4 && nz > 0.2) y += (ny - 0.4) * nz * 0.03;
    if (ny < 0 && nz < 0) y += ny * -nz * 0.06;
    p.setXYZ(i, x, y, z);
  }
  shell.computeVertexNormals();
  const hood = mesh(shell, M.cloth, c.x, c.y, c.z);
  ride(h, fit, "head", hood);
  // Front of the hood (to sit the mask on).
  const zFront = shellAt(info, Math.PI / 2, Math.PI / 2) * r.z + 0.016;

  const g = new Group();
  g.position.copy(c);
  const eyeL = fit.rest.eyeL.clone().sub(c);
  const eyeR = fit.rest.eyeR.clone().sub(c);
  const eyeY = (eyeL.y + eyeR.y) / 2;
  const fw = r.x * 2 * 1.02;
  const fh = r.y * 2 * 0.9;
  const cy = eyeY - fh * 0.2;
  const ey = eyeY - cy;
  const R = r.z * 1.05;
  const D = 0.3;
  const z0 = zFront + 0.006;
  const holes = [almond(1, ey, fw * 0.4), almond(-1, ey, fw * 0.4)];
  const face = wrapPlate({ w: fw, h: fh, t: 0.012, bend: R, dome: D, taper: 0.4, strips: 18, holes, corner: 0.03 });
  g.add(put(face, M.obsidian, [0, cy, z0]));
  // Eye glow behind the slits (almond-shaped, slightly bigger).
  const eyes: Vector3[] = [];
  for (const s of [1, -1]) {
    const sh = new Shape();
    almond(s, 0, fw * 0.42).forEach(([x, y], i) => (i ? sh.lineTo(x * 1.06, y * 1.15) : sh.moveTo(x * 1.06, y * 1.15)));
    sh.closePath();
    const eg = new ExtrudeGeometry(sh, { depth: 0.002, bevelEnabled: false });
    const at = onPlate(0, ey, R, D, z0 - 0.007);
    const em = put(eg, M.hot, [0, cy + at.y, at.z]);
    g.add(em);
    eyes.push(new Vector3(s * fw * 0.24, cy + ey + 0.006, z0).add(c));
  }
  // Brow band and a crest (gold); the nose ridge; the muzzle.
  const brow = wrapPlate({ w: fw * 1.04, h: 0.022, t: 0.012, bend: R + 0.004, strips: 14, corner: 0.008, taper: 0.9 });
  const bp = onPlate(0, ey + 0.026, R, D, z0 + 0.008);
  g.add(put(brow, M.gold, [0, cy + bp.y, bp.z]));
  const crest = new Shape();
  crest.moveTo(-0.016, 0);
  crest.quadraticCurveTo(-0.01, 0.03, 0, 0.058);
  crest.quadraticCurveTo(0.01, 0.03, 0.016, 0);
  crest.closePath();
  const cg = new ExtrudeGeometry(crest, { depth: 0.008, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 });
  g.add(put(cg, M.gold, [0, cy + bp.y + 0.008, bp.z - 0.004], rotX(-0.25)));
  const nose = wrapPlate({ w: 0.024, h: fh * 0.36, t: 0.012, bend: 0.03, strips: 4, corner: 0.006, taper: 1.6 });
  const np = onPlate(0, ey - fh * 0.16, R, D, z0 + 0.01);
  g.add(put(nose, M.gold, [0, cy + np.y, np.z], rotX(-0.12)));
  const muzzle = wrapPlate({ w: fw * 0.42, h: 0.045, t: 0.014, bend: 0.05, dome: 0.06, strips: 10, corner: 0.015, taper: 0.7 });
  const mp = onPlate(0, ey - fh * 0.38, R, D, z0 + 0.016);
  g.add(put(muzzle, M.obsidian, [0, cy + mp.y, mp.z]));
  // Yoruba cheek marks (pẹ́lé): three bars a side, glowing.
  for (const s of [1, -1])
    for (let i = 0; i < 3; i++) {
      const pp = onPlate(s * fw * 0.27, ey - 0.03 - i * 0.011, R, D, z0 + 0.007);
      const bar = put(rbox(0.026, 0.0035, 0.004, 0.0015), level >= 2 ? M.glow : M.gold, [pp.x, cy + pp.y, pp.z], rotY((s * pp.x) / R));
      g.add(bar);
    }
  // Leopard ears on the hood.
  for (const s of [1, -1]) {
    const ear = new Shape();
    ear.moveTo(-0.03, 0);
    ear.quadraticCurveTo(-0.022, 0.05, 0.004, 0.064);
    ear.quadraticCurveTo(0.03, 0.03, 0.03, 0);
    ear.closePath();
    const eg = new ExtrudeGeometry(ear, { depth: 0.012, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 });
    eg.translate(0, 0, -0.006);
    const e = put(eg, M.obsidian, [s * r.x * 0.62, r.y * 1.0, -0.005], then(rotZ(-s * 0.35), rotY(s * 0.25)));
    g.add(e);
    const rim = new ExtrudeGeometry(ear, { depth: 0.004, bevelEnabled: false });
    rim.scale(0.6, 0.6, 1);
    g.add(put(rim, level >= 2 ? M.glow : M.gold, [s * r.x * 0.62, r.y * 1.0 + 0.008, 0.01], then(rotZ(-s * 0.35), rotY(s * 0.25))));
  }
  if (level >= 3) {
    // Moving parts: ear-blades swept back from the temples; the jaw plates part, light between.
    for (const s of [1, -1]) {
      const pts = [new Vector3(s * r.x * 0.95, eyeY + 0.01, r.z * 0.6), new Vector3(s * r.x * 1.15, eyeY + 0.04, 0), new Vector3(s * r.x * 1.1, eyeY + 0.09, -r.z * 0.9)];
      g.add(put(horn(pts, 0.013, 0.001, 16, 6), M.gold, [0, 0, 0]));
      const pts2 = pts.map((q) => q.clone().add(new Vector3(0, -0.025, 0.0)));
      g.add(put(horn(pts2, 0.008, 0.001, 16, 6), M.glow, [0, 0, 0]));
      const jaw = wrapPlate({ w: fw * 0.28, h: 0.05, t: 0.012, bend: R * 0.9, strips: 6, corner: 0.012, taper: 0.6 });
      const jp = onPlate(s * fw * 0.26, ey - fh * 0.5, R, D, z0 + 0.004);
      g.add(put(jaw, M.obsidian, [jp.x + s * 0.008, cy + jp.y - 0.006, jp.z], then(rotZ(s * 0.2), rotY(s * 0.4))));
    }
    const seam = put(rbox(fw * 0.5, 0.004, 0.006, 0.002), M.glow, [0, cy + mp.y - 0.028, mp.z - 0.006]);
    g.add(seam);
  }
  if (level >= 5) {
    // The crown of spears: a halo of floating blades behind the head.
    const halo = new Group();
    halo.position.set(0, 0.03, -r.z * 1.6);
    halo.add(put(new TorusGeometry(0.2, 0.006, 8, 64), M.glow, [0, 0, 0]));
    halo.add(put(new TorusGeometry(0.235, 0.003, 6, 64), M.gold, [0, 0, 0]));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const L = i % 2 ? 0.08 : 0.13;
      const bl = new Shape();
      bl.moveTo(0, 0);
      bl.quadraticCurveTo(0.014, L * 0.4, 0, L);
      bl.quadraticCurveTo(-0.014, L * 0.4, 0, 0);
      const bg = new ExtrudeGeometry(bl, { depth: 0.003, bevelEnabled: false });
      const b = put(bg, i % 2 ? M.gold : M.glow, [Math.cos(a) * 0.245, Math.sin(a) * 0.245, 0], rotZ(a - Math.PI / 2));
      halo.add(b);
    }
    g.add(halo);
  }
  ride(h, fit, "head", g);
  return { eyes };
}

function ring(r: number, t: number, M: Material, pos: Vector3): Mesh {
  const m = mesh(new TorusGeometry(r, t, 10, 40), M, pos.x, pos.y, pos.z);
  m.rotation.x = Math.PI / 2;
  return m;
}

/** Royal neck rings, armlets, wrist cuffs. */
function rings(h: Human, fit: Fit, M: MythMats, level: Level): void {
  const nb = fit.box.neck;
  const nr = nb ? Math.max(nb.max.x - nb.min.x, nb.max.z - nb.min.z) / 2 + 0.02 : 0.07;
  const n = 5;
  const top = fit.rest.head.y - 0.03;
  const bot = fit.rest.neck.y - 0.02;
  const grp = new Group();
  for (let i = 0; i < n; i++) {
    const y = bot + ((top - bot) * i) / (n - 1);
    const rr = nr * (1.32 - i * 0.06);
    grp.add(ring(rr, 0.0085, i === 2 && level >= 2 ? M.glow : M.gold, new Vector3(fit.rest.neck.x, y, fit.rest.neck.z + 0.008)));
  }
  ride(h, fit, "neck", grp);
  for (const s of ["L", "R"] as const) {
    const ua = fit.box[`upperArm${s}` as BoneName]!;
    const cx = (ua.min.x + ua.max.x) / 2;
    const cz = (ua.min.z + ua.max.z) / 2;
    const rad = Math.max(ua.max.z - ua.min.z, 0.08) / 2 + 0.008;
    // Armlets: the upper arm hangs down, so the ring lies flat (round the Y axis).
    const y = ua.min.y + (ua.max.y - ua.min.y) * 0.55;
    for (const dy of [0, 0.02]) ride(h, fit, `upperArm${s}` as BoneName, ring(rad, 0.006, M.gold, new Vector3(cx, y + dy, cz)));
    const fa = fit.box[`foreArm${s}` as BoneName]!;
    const wr = fit.rest[`hand${s}` as BoneName];
    const frad = Math.max(fa.max.z - fa.min.z, 0.06) / 2 + 0.012;
    ride(h, fit, `foreArm${s}` as BoneName, ring(frad, 0.008, level >= 2 ? M.glow : M.gold, new Vector3(wr.x, wr.y + 0.03, wr.z)));
  }
}

/** Chest: obsidian cuirass, gold trim, the Àṣẹ core (the colour core) in the sternum. */
function chest(h: Human, fit: Fit, M: MythMats, level: Level): void {
  const top = fit.rest.neck.y - 0.05;
  const bot = fit.rest.spine.y - 0.06;
  const tb = torsoBand(h, bot, top);
  const W = tb.max.x - tb.min.x;
  const Hh = top - bot;
  const Dd = tb.max.z - tb.min.z;
  const g = new Group();
  g.position.set((tb.min.x + tb.max.x) / 2, (top + bot) / 2, (tb.min.z + tb.max.z) / 2);
  const front = wrapPlate({ w: W * 1.06, h: Hh * 0.56, t: 0.016, bend: W * 0.6, dome: 0.5, taper: 0.78, strips: 16, corner: 0.035 });
  g.add(put(front, M.obsidian, [0, Hh * 0.2, Dd / 2 + 0.028]));
  // Gold rim along the top edge (a collar plate) and a chevron of trim.
  const collar = wrapPlate({ w: W * 0.9, h: 0.035, t: 0.012, bend: W * 0.5, strips: 14, corner: 0.01, taper: 0.84 });
  g.add(put(collar, M.gold, [0, Hh * 0.47, Dd / 2 + 0.02]));
  for (const s of [1, -1]) {
    const ch = wrapPlate({ w: W * 0.36, h: 0.02, t: 0.01, bend: W * 0.6, strips: 8, corner: 0.006 });
    g.add(put(ch, M.gold, [s * W * 0.17, Hh * 0.12, Dd / 2 + 0.05], then(rotZ(s * 0.45), rotY(s * 0.12))));
  }
  for (let i = 0; i < 3; i++) {
    const lame = wrapPlate({ w: W * (0.8 - i * 0.05), h: Hh * 0.12, t: 0.011, bend: W * 0.58, strips: 12, corner: 0.012, taper: 0.94 });
    g.add(put(lame, i === 1 ? M.gold : M.obsidian, [0, -Hh * (0.15 + i * 0.12), Dd / 2 + 0.026 - i * 0.004]));
  }
  const back = wrapPlate({ w: W * 1.04, h: Hh * 0.8, t: 0.016, bend: W * 0.6, dome: 0.6, strips: 14, corner: 0.03 });
  g.add(put(back, M.obsidian, [0, Hh * 0.06, -Dd / 2 - 0.028], rotY(Math.PI)));
  // The core: a gold sun-ring, a diamond-cut gem.
  const cz = Dd / 2 + 0.06;
  g.add(put(new TorusGeometry(0.046, 0.011, 10, 32), M.gold, [0, Hh * 0.2, cz]));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(put(rbox(0.01, 0.026, 0.008, 0.003), M.gold, [Math.cos(a) * 0.066, Hh * 0.2 + Math.sin(a) * 0.066, cz - 0.004], rotZ(a - Math.PI / 2)));
  }
  const gem = new SphereGeometry(0.034, 6, 4);
  gem.scale(1, 1, 0.5);
  const gm = put(gem, M.glow, [0, Hh * 0.2, cz + 0.002]);
  g.add(gm);
  ride(h, fit, "chest", g);
}

/** The right pauldron: layered obsidian lames, gold edges. The left shoulder carries the pelt. */
function shoulders(h: Human, fit: Fit, M: MythMats, level: Level): void {
  for (const side of [-1, 1] as const) {
    const s = side === 1 ? "L" : "R";
    const ua = `upperArm${s}` as BoneName;
    const sh = fit.rest[ua];
    const g = new Group();
    const big = side === -1 ? 1.35 : 0.95;
    const face = then(rotY((side * Math.PI) / 2), rotZ(side * 0.95));
    g.add(put(wrapPlate({ w: 0.22 * big, h: 0.12 * big, t: 0.014, bend: 0.085 * big, dome: 0.12 * big, corner: 0.03, strips: 12 }), M.obsidian, [side * 0.045 * big, 0, 0], face));
    g.add(put(wrapPlate({ w: 0.235 * big, h: 0.13 * big, t: 0.007, bend: 0.088 * big, dome: 0.12 * big, corner: 0.03, strips: 12 }), M.gold, [side * 0.04 * big, -0.003, 0], face));
    const lames = side === -1 ? 4 : 2;
    for (let k = 1; k <= lames; k++) {
      const q = then(rotY((side * Math.PI) / 2), rotZ(side * (0.32 - k * 0.07)));
      g.add(put(wrapPlate({ w: (0.21 - k * 0.012) * big, h: 0.065 * big, t: 0.012, bend: (0.08 - k * 0.004) * big, corner: 0.015, strips: 10, taper: 0.92 }), k === lames ? M.gold : M.obsidian, [side * (0.05 + k * 0.01) * big, -k * 0.046 * big, 0], q));
    }
    if (side === -1 && level >= 3) {
      // Three short claw-blades rake back off the big pauldron.
      for (let i = 0; i < 3; i++) {
        const zz = (i - 1) * 0.05;
        const base = new Vector3(side * 0.1 * big, 0.02 * big, zz);
        const tip = base.clone().add(new Vector3(side * 0.05, 0.08 - Math.abs(zz) * 0.6, -0.06));
        g.add(put(horn([base, base.clone().lerp(tip, 0.5).add(new Vector3(side * 0.012, 0, 0)), tip], 0.014, 0.001, 10, 6), M.gold, [0, 0, 0]));
      }
    }
    g.position.copy(sh).add(new Vector3(side * 0.01, 0, 0));
    ride(h, fit, ua, g);
  }
}

/** Vambraces, greaves, knee cops, armoured boots. */
function limbs(h: Human, fit: Fit, M: MythMats): void {
  for (const s of ["L", "R"] as const) {
    const sign = s === "L" ? 1 : -1;
    const fa = `foreArm${s}` as BoneName;
    const fb = fit.box[fa]!;
    const flen = fb.max.y - fb.min.y;
    const vam = wrapPlate({ w: 0.15, h: flen * 0.7, t: 0.01, bend: 0.05, strips: 10, corner: 0.012, taper: 0.82 });
    ride(h, fit, fa, put(vam, M.obsidian, [(fb.min.x + fb.max.x) / 2 + sign * 0.022, (fb.min.y + fb.max.y) / 2, (fb.min.z + fb.max.z) / 2], rotY((sign * Math.PI) / 2)));
    const shn = `shin${s}` as BoneName;
    const sb = fit.box[shn]!;
    const knee = fit.rest[shn];
    ride(h, fit, shn, put(wrapPlate({ w: 0.11, h: 0.1, t: 0.014, bend: 0.06, dome: 0.07, strips: 8, corner: 0.02 }), M.gold, [(sb.min.x + sb.max.x) / 2, knee.y - 0.01, sb.max.z + 0.022]));
    ride(h, fit, shn, put(wrapPlate({ w: 0.13, h: (sb.max.y - sb.min.y) * 0.6, t: 0.012, bend: 0.06, strips: 10, corner: 0.015, taper: 0.78 }), M.obsidian, [(sb.min.x + sb.max.x) / 2, (sb.min.y + sb.max.y) / 2 - 0.02, sb.max.z + 0.012]));
    const ft = fit.box[`foot${s}` as BoneName]!;
    const len = ft.max.z - ft.min.z + 0.035;
    const wid = ft.max.x - ft.min.x + 0.03;
    const b = boot(len, wid, 0.085, M.leather, M.dark, true, M);
    b.position.set((ft.min.x + ft.max.x) / 2, ft.min.y - 0.004, (ft.min.z + ft.max.z) / 2 + 0.008);
    ride(h, fit, `foot${s}` as BoneName, b);
  }
}

/** The war-belt (woven kente band, gold buckle disc) and the hide war-skirt with gold tips. */
function waist(h: Human, fit: Fit, M: MythMats, level: Level): void {
  const y = fit.rest.spine.y - 0.07;
  const tb = torsoBand(h, y - 0.06, y + 0.02);
  const cx = (tb.min.x + tb.max.x) / 2;
  const cz = (tb.min.z + tb.max.z) / 2;
  const rx = (tb.max.x - tb.min.x) / 2 + 0.03;
  const rz = (tb.max.z - tb.min.z) / 2 + 0.03;
  const belt = new CylinderGeometry(1, 1, 0.07, 48, 1, true);
  belt.scale(rx, 1, rz);
  const bm = mesh(belt, M.kente, cx, y, cz);
  (bm.material as Material).side = DoubleSide;
  ride(h, fit, "hips", bm);
  const buckle = mesh(new CylinderGeometry(0.04, 0.04, 0.012, 24), M.gold, cx, y, cz + rz + 0.004);
  buckle.rotation.x = Math.PI / 2;
  ride(h, fit, "hips", buckle);
  ride(h, fit, "hips", mesh(new SphereGeometry(0.014, 8, 6), level >= 2 ? M.hot : M.glow, cx, y, cz + rz + 0.012));
  // Strips: hide at the front and back, plates over the thighs.
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const sx = Math.sin(a);
    const cz2 = Math.cos(a);
    const side = Math.abs(sx) > 0.7;
    const len = side ? 0.2 : 0.3 + Math.abs(cz2) * 0.05;
    const px = cx + sx * (rx + 0.008);
    const pz = cz + cz2 * (rz + 0.008);
    const strip = new Group();
    strip.add(put(rbox(side ? 0.06 : 0.04, len, 0.006, 0.003), side ? M.obsidian : M.leather, [0, -len / 2, 0]));
    strip.add(put(rbox(side ? 0.06 : 0.04, 0.02, 0.009, 0.003), M.gold, [0, -len + 0.01, 0]));
    strip.position.set(px, y - 0.03, pz);
    strip.quaternion.copy(then(rotX(-0.12), rotY(a)));
    const bone: BoneName = side ? (sx > 0 ? "thighL" : "thighR") : "hips";
    ride(h, fit, bone, strip);
  }
}

/** The leopard pelt: over the left shoulder, hanging down the back, flaring with the wind. */
function pelt(h: Human, fit: Fit, M: MythMats, wind = 0.4): void {
  const tb = torsoBand(h, fit.rest.spine.y, fit.rest.neck.y - 0.05);
  const W = 0.62;
  const L = 1.2;
  const geo = new PlaneGeometry(W, L, 28, 40);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const t = Math.max(0, Math.min(1, (L / 2 - y) / L));
    const fold = Math.sin((x / W) * Math.PI * 6 + t * 2) * 0.03 * (0.25 + t);
    const wrap = -Math.pow(Math.abs(x) / (W / 2), 2) * 0.14 * (1 - t * 0.5);
    // Wind lifts the hem out behind and to the right.
    const blow = Math.pow(t, 1.6) * wind;
    const taper = 0.55 + 0.45 * Math.min(1, t * 1.6);
    p.setXYZ(i, x * taper - blow * 0.35, y + blow * 0.12, fold + wrap - t * 0.1 - blow * 0.55);
  }
  geo.computeVertexNormals();
  const cape = new Mesh(geo, M.hide);
  cape.castShadow = true;
  cape.rotation.y = Math.PI;
  const g = new Group();
  g.add(cape);
  g.position.set((tb.min.x + tb.max.x) / 2 + 0.04, fit.rest.neck.y - 0.7, tb.min.z - 0.07);
  g.rotation.z = -0.1;
  ride(h, fit, "chest", g);
  // The mantle over the left shoulder: a curved piece of pelt and a gold clasp at the chest.
  const sh = fit.rest.upperArmL;
  const man = new SphereGeometry(0.16, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
  man.scale(1.05, 0.75, 1.15);
  const mm = mesh(man, M.hide, sh.x - 0.02, sh.y + 0.0, sh.z);
  ride(h, fit, "upperArmL", mm);
  const clasp = mesh(new CylinderGeometry(0.032, 0.032, 0.01, 6), M.gold, sh.x - 0.1, sh.y - 0.06, tb.max.z + 0.06);
  clasp.rotation.x = Math.PI / 2;
  ride(h, fit, "chest", clasp);
}

// ── Weapons ──────────────────────────────────────────────────────────────────

/** Ọ̀kọ̀ Ògún: a 2 m spear, leaf blade with a lit fuller, gold collars, the core gem, red ribbons; local +Y up the shaft, base at 0. */
export function spear(M: MythMats, level: Level): Group {
  const g = new Group();
  const L = 1.86;
  g.add(put(new CylinderGeometry(0.0135, 0.0145, L, 14), M.shaft, [0, L / 2, 0]));
  for (const y of [0.25, 0.9, 0.95, 1.0, 1.55, 1.6]) g.add(put(new CylinderGeometry(0.0175, 0.0175, 0.02, 14), M.gold, [0, y, 0]));
  g.add(put(new CylinderGeometry(0.016, 0.016, 0.3, 14), M.leather, [0, 1.22, 0]));
  g.add(put(new CylinderGeometry(0.0, 0.016, 0.1, 10), M.gold, [0, -0.05, 0], rotX(Math.PI)));
  // Socket and gem.
  g.add(put(new CylinderGeometry(0.014, 0.022, 0.09, 14), M.gold, [0, L + 0.04, 0]));
  g.add(put(new SphereGeometry(0.013, 8, 6), M.hot, [0, L + 0.03, 0.02]));
  // Leaf blade.
  const BL = 0.42;
  const BW = 0.04;
  const s = new Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(BW * 1.3, BL * 0.15, BW, BL * 0.55, 0, BL);
  s.bezierCurveTo(-BW, BL * 0.55, -BW * 1.3, BL * 0.15, 0, 0);
  const bg = new ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.006, bevelSegments: 2, curveSegments: 16 });
  bg.translate(0, 0, -0.002);
  g.add(put(bg, M.blade, [0, L + 0.08, 0]));
  // The fuller: a lit line both sides.
  const f = new Shape();
  f.moveTo(0, 0);
  f.bezierCurveTo(BW * 0.25, BL * 0.2, BW * 0.2, BL * 0.6, 0, BL * 0.85);
  f.bezierCurveTo(-BW * 0.2, BL * 0.6, -BW * 0.25, BL * 0.2, 0, 0);
  const fg = new ExtrudeGeometry(f, { depth: 0.012, bevelEnabled: false, curveSegments: 12 });
  fg.translate(0, 0, -0.006);
  g.add(put(fg, level >= 3 ? M.hot : level === 2 ? M.glow : M.gold, [0, L + 0.1, 0]));
  // Ribbons under the head.
  const rib = new MeshStandardMaterial({ color: 0x7a0e0a, roughness: 0.8, side: DoubleSide });
  for (let i = 0; i < 3; i++) {
    const rg = new PlaneGeometry(0.022, 0.26, 1, 10);
    const rp = rg.attributes.position;
    for (let k = 0; k < rp.count; k++) {
      const yy = rp.getY(k);
      const t = (0.13 - yy) / 0.26;
      rp.setXYZ(k, rp.getX(k) + t * t * 0.06 * (i - 1), yy, Math.sin(t * 5 + i) * 0.015 + t * 0.03);
    }
    g.add(put(rg, rib, [(i - 1) * 0.012, L - 0.08, 0.012], rotY(i * 0.7)));
  }
  if (level >= 3) {
    // Energy coiling round the blade.
    const pts: Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI * 6;
      const rr = 0.03 + Math.sin(t * Math.PI) * 0.03;
      pts.push(new Vector3(Math.cos(a) * rr, L + 0.02 + t * 0.46, Math.sin(a) * rr));
    }
    g.add(put(new TubeGeometry(new CatmullRomCurve3(pts), 120, 0.0025, 5), M.hot, [0, 0, 0]));
  }
  g.traverse((o) => ((o as Mesh).castShadow = true));
  return g;
}

/** The àdá: a curved blade in a back scabbard, its edge lit. */
function ada(M: MythMats, level: Level): Group {
  const g = new Group();
  const s = new Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.08, 0.3, 0.03, 0.62);
  s.quadraticCurveTo(0.0, 0.66, -0.03, 0.6);
  s.quadraticCurveTo(0.02, 0.3, -0.035, 0.02);
  s.closePath();
  const bg = new ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.004, bevelSegments: 1, curveSegments: 16 });
  g.add(put(bg, M.blade, [0, 0.0, 0]));
  const e = new Shape();
  e.moveTo(0.012, 0.03);
  e.quadraticCurveTo(0.088, 0.3, 0.036, 0.6);
  e.quadraticCurveTo(0.068, 0.3, 0.002, 0.03);
  e.closePath();
  g.add(put(new ExtrudeGeometry(e, { depth: 0.01, bevelEnabled: false }), level >= 2 ? M.glow : M.gold, [0, 0, -0.003]));
  g.add(put(new CylinderGeometry(0.016, 0.016, 0.16, 12), M.leather, [0, -0.09, 0.002]));
  g.add(put(rbox(0.11, 0.018, 0.03, 0.006), M.gold, [0, 0, 0.002]));
  g.add(put(new SphereGeometry(0.02, 10, 8), M.gold, [0, -0.18, 0.002]));
  return g;
}

// ── The operator ────────────────────────────────────────────────────────────

export interface Warrior {
  h: Human;
  fit: Fit;
  M: MythMats;
  level: Level;
  core: Core;
  eyes: Vector3[];
}

export function warrior(opts: { level: Level; core?: Core; seed?: number; wind?: number; back?: "ada" | "spear" | "none" }): Warrior {
  const level = opts.level;
  const core = opts.core ?? "gold";
  const look = cleanLook({ body: "f", skin: 6, hair: "lowcut", outfit: "street", extras: [], height: 1 });
  look.hoodie = 2;
  const h = new Human(look, 2, { featured: true, seed: opts.seed ?? 0.4 });
  useHuman(h);
  const fit = measure(h);
  const M = mythMats(level, core);
  warriorSuit(h, level, core);
  const { eyes } = headGear(h, fit, M, level);
  rings(h, fit, M, level);
  chest(h, fit, M, level);
  shoulders(h, fit, M, level);
  limbs(h, fit, M);
  waist(h, fit, M, level);
  if (level >= 2) pelt(h, fit, M, opts.wind ?? 0.4);
  if ((opts.back ?? "ada") === "ada") {
    const tb = torsoBand(h, fit.rest.spine.y, fit.rest.neck.y - 0.05);
    const b = ada(M, level);
    b.position.set(0.02, fit.rest.chest.y - 0.12, tb.min.z - (level >= 2 ? 0.09 : 0.05));
    b.quaternion.copy(then(rotY(Math.PI), rotZ(-0.6)));
    ride(h, fit, "chest", b);
  }
  h.mesh.scale.set(1.1, 1.08, 1.1);
  h.mesh.castShadow = true;
  h.mesh.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return { h, fit, M, level, core, eyes };
}

/** Let the idle settle, facing `yaw`; speed > 0 runs. */
export function settleW(w: Warrior, yaw = 0, seconds = 1.6, speed = 0): void {
  w.h.mesh.rotation.y = yaw;
  for (let t = 0; t < seconds; t += 1 / 60) w.h.update(1 / 60, speed);
  w.h.mesh.updateMatrixWorld(true);
}

/** The spear planted at her right, the right hand round it. */
export function plantSpear(scene: Scene | Group, w: Warrior): Group {
  const h = w.h;
  h.mesh.updateMatrixWorld(true);
  const fwd = new Vector3(0, 0, 1).applyQuaternion(h.mesh.quaternion);
  const left = new Vector3(1, 0, 0).applyQuaternion(h.mesh.quaternion);
  const shR = h.bone("upperArmR").getWorldPosition(new Vector3());
  const base = h.mesh.position.clone().addScaledVector(left, -0.42).addScaledVector(fwd, 0.16);
  const sp = spear(w.M, w.level);
  sp.position.copy(base);
  sp.rotation.y = h.mesh.rotation.y;
  sp.rotation.z = 0.04;
  scene.add(sp);
  const gripY = shR.y - 0.3;
  const onShaft = base.clone().setY(gripY);
  reach(h, "R", onShaft.clone().addScaledVector(left, 0.075).addScaledVector(fwd, -0.01), shR.clone().addScaledVector(left, -0.5).addScaledVector(fwd, -0.3));
  grip(h, "R", 1);
  h.posed();
  return sp;
}

/** The right arm thrust forward-up (the throw's follow-through, or a war cry). */
export function raiseArm(w: Warrior, side: "L" | "R", target: Vector3, pole: Vector3, fist = 1): void {
  reach(w.h, side, target, pole);
  grip(w.h, side, fist);
  w.h.posed();
}

// ── VFX ──────────────────────────────────────────────────────────────────────

const pointsMat = (blend = AdditiveBlending) =>
  new ShaderMaterial({
    uniforms: { map: { value: softDot() }, scale: { value: 900 } },
    vertexShader: `attribute float size; attribute vec3 tint; varying vec3 vC;
      uniform float scale;
      void main() { vC = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(size * scale / max(-mv.z, 0.05), 40.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; varying vec3 vC;
      void main() { float a = texture2D(map, gl_PointCoord).r; gl_FragColor = vec4(vC * a, a); }`,
    blending: blend,
    transparent: true,
    depthWrite: false,
  });

/** Embers rising from the shoulders, back and weapon; dark-flame tongues; a light. */
export function aura(scene: Scene, w: Warrior, opts: { count?: number; seed?: number; spearTip?: Vector3; strength?: number } = {}): void {
  const L = w.level;
  if (L < 3) {
    if (L === 2) {
      // A faint haze of motes only.
      embers(scene, w, 90, opts.seed ?? 3, 0.5);
    }
    return;
  }
  const n = opts.count ?? (L === 3 ? 900 : L === 4 ? 1300 : 1800);
  embers(scene, w, n, opts.seed ?? 3, opts.strength ?? 1);
  const C = CORES[w.core];
  // Flame tongues off the shoulders and the hood: columns of big soft points, hot at the root.
  const fp: number[] = [];
  const fc: number[] = [];
  const fs: number[] = [];
  const Cg = new Color(C.glow);
  const Ch = new Color(C.hot);
  reseed(17);
  const roots: [BoneName, number][] = [["upperArmR", 1], ["upperArmL", 0.8], ["clavR", 0.7], ["clavL", 0.6], ["head", 0.5]];
  for (const [b, k] of roots) {
    const at = w.h.bone(b).getWorldPosition(new Vector3());
    const tongues = L >= 5 ? 6 : L >= 4 ? 5 : 3;
    for (let t = 0; t < tongues; t++) {
      const base = at.clone().add(new Vector3((rnd() - 0.5) * 0.16, 0.04, (rnd() - 0.6) * 0.14));
      const hgt = (0.18 + rnd() * 0.22) * k * (L >= 5 ? 1.5 : 1);
      const lean = (rnd() - 0.3) * 0.08;
      for (let i = 0; i < 14; i++) {
        const u = i / 13;
        fp.push(base.x + lean * u + Math.sin(u * 6 + t) * 0.012, base.y + u * hgt, base.z - u * 0.03);
        const c = Ch.clone().lerp(Cg, u).multiplyScalar((1 - u) * 0.5 + 0.08);
        fc.push(c.r, c.g, c.b);
        fs.push(0.05 * (1 - u * 0.75) * k);
      }
    }
  }
  const fg = new BufferGeometry();
  fg.setAttribute("position", new Float32BufferAttribute(fp, 3));
  fg.setAttribute("tint", new Float32BufferAttribute(fc, 3));
  fg.setAttribute("size", new Float32BufferAttribute(fs, 1));
  scene.add(new Points(fg, pointsMat()));
  const chestAt = w.h.bone("chest").getWorldPosition(new Vector3());
  const glow = new PointLight(C.glow, L >= 4 ? 2.4 : 1.6, 6, 2);
  glow.position.copy(chestAt).add(new Vector3(0, 0.3, 1.4).applyQuaternion(w.h.mesh.quaternion));
  scene.add(glow);
  const low = new PointLight(C.glow, 1.2, 4, 2);
  low.position.copy(w.h.mesh.position).add(new Vector3(0, 0.05, 1.1).applyQuaternion(w.h.mesh.quaternion));
  scene.add(low);
}

function embers(scene: Scene, w: Warrior, n: number, seed: number, strength: number): void {
  const C = new Color(CORES[w.core].glow);
  const Hc = new Color(CORES[w.core].hot);
  reseed(seed);
  const em: [Vector3, number][] = (
    [
      ["upperArmR", 3],
      ["upperArmL", 2],
      ["clavR", 2],
      ["clavL", 2],
      ["chest", 2],
      ["spine", 1],
      ["head", 1],
      ["foreArmR", 1],
      ["hips", 1],
    ] as [BoneName, number][]
  ).map(([b, wgt]) => [w.h.bone(b).getWorldPosition(new Vector3()), wgt]);
  const tot = em.reduce((a, e) => a + e[1], 0);
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  for (let i = 0; i < n; i++) {
    let k = rnd() * tot;
    let e = em[0];
    for (const x of em) {
      k -= x[1];
      if (k <= 0) {
        e = x;
        break;
      }
    }
    const age = Math.pow(rnd(), 0.8);
    const rise = age * (0.5 + rnd() * 1.1);
    const a = rnd() * Math.PI * 2 + age * 4;
    const rr = 0.08 + age * 0.25 * rnd();
    const p = e[0].clone().add(new Vector3(Math.cos(a) * rr + age * 0.18, rise + (rnd() - 0.5) * 0.06, Math.sin(a) * rr * 0.8 - age * 0.05));
    pos.push(p.x, p.y, p.z);
    const c = Hc.clone().lerp(C, Math.min(1, age * 1.4)).multiplyScalar((1 - age * 0.85) * (0.6 + rnd() * 1.0) * strength);
    col.push(c.r, c.g, c.b);
    size.push((0.006 + rnd() * 0.012) * (1 - age * 0.6) * (rnd() < 0.05 ? 2.5 : 1));
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("tint", new Float32BufferAttribute(col, 3));
  g.setAttribute("size", new Float32BufferAttribute(size, 1));
  scene.add(new Points(g, pointsMat()));
}

/** Embers in a region (for the ability shots): a box or a column. */
export function sparks(scene: Scene, core: Core, n: number, at: Vector3, spread: Vector3, seed = 1, k = 1, sizeK = 1): void {
  const C = new Color(CORES[core].glow);
  const Hc = new Color(CORES[core].hot);
  reseed(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = rnd();
    pos.push(at.x + (rnd() - 0.5) * spread.x, at.y + rnd() * spread.y, at.z + (rnd() - 0.5) * spread.z);
    const c = Hc.clone().lerp(C, t).multiplyScalar((1 - t * 0.7) * (1 + rnd() * 2) * k);
    col.push(c.r, c.g, c.b);
    size.push((0.008 + rnd() * 0.018) * sizeK);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("tint", new Float32BufferAttribute(col, 3));
  g.setAttribute("size", new Float32BufferAttribute(size, 1));
  scene.add(new Points(g, pointsMat()));
}

/** The glyph circle at her feet. */
export function glyphCircle(scene: Scene, core: Core, at: Vector3, radius: number, k = 1, rot = 0): Mesh {
  const m = new Mesh(new PlaneGeometry(radius * 2, radius * 2), new MeshBasicMaterial({ map: circleTex(), color: new Color(CORES[core].glow).multiplyScalar(1.6 * k), blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = rot;
  m.position.copy(at).add(new Vector3(0, 0.012, 0));
  scene.add(m);
  return m;
}

export function pawPrint(scene: Scene, core: Core, at: Vector3, yaw: number, k = 1): void {
  const m = new Mesh(new PlaneGeometry(0.16, 0.16), new MeshBasicMaterial({ map: pawTex(), color: new Color(CORES[core].glow).multiplyScalar(2 * k), blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = yaw;
  m.position.copy(at).setY(0.014);
  scene.add(m);
}

/** A ghost (ancestral spirit, afterimage): additive fresnel light, fading into mist at the feet. */
export function ghostMaterial(core: Core, k = 1): MeshLambertMaterial {
  const C = CORES[core];
  const m = new MeshLambertMaterial({ color: 0x000000, emissive: C.glow, emissiveIntensity: 1, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.gk = { value: k };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vH;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvH = position.y;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vH; uniform float gk;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float fr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
        float band = 0.85 + 0.15 * sin(vH * 90.0);
        totalEmissiveRadiance *= (0.03 + fr * 0.7) * band * smoothstep(0.0, 0.9, vH) * gk;`,
      );
  };
  m.customProgramCacheKey = () => `ghost:${core}:${k}`;
  return m;
}

export function ghostify(root: Object3D, mat: Material): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) {
      m.material = mat;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });
}

/** An ancestral spirit: an unmasked Agojie in light, holding a spear. */
export function spirit(scene: Scene, core: Core, at: Vector3, yaw: number, scale: number, hair: "braids" | "afro" | "bun" | "lowcut", seed: number, k = 1): Human {
  const look = cleanLook({ body: "f", skin: 6, hair, outfit: "street", extras: [], height: 1 });
  const h = new Human(look, 2, { featured: true, seed });
  h.mesh.position.copy(at);
  h.mesh.rotation.y = yaw;
  h.mesh.scale.setScalar(scale);
  scene.add(h.mesh);
  for (let t = 0; t < 1.6; t += 1 / 60) h.update(1 / 60, 0);
  h.mesh.updateMatrixWorld(true);
  const gm = ghostMaterial(core, k);
  const M = mythMats(2, core);
  const sp = spear(M, 2);
  const left = new Vector3(1, 0, 0).applyQuaternion(h.mesh.quaternion);
  const fwd = new Vector3(0, 0, 1).applyQuaternion(h.mesh.quaternion);
  sp.position.copy(at).addScaledVector(left, -0.4 * scale).addScaledVector(fwd, 0.15 * scale);
  sp.scale.setScalar(scale);
  scene.add(sp);
  const shR = h.bone("upperArmR").getWorldPosition(new Vector3());
  reach(h, "R", sp.position.clone().setY(shR.y - 0.3 * scale).addScaledVector(left, 0.075 * scale), shR.clone().addScaledVector(left, -0.5).addScaledVector(fwd, -0.3));
  grip(h, "R", 1);
  h.posed();
  ghostify(h.mesh, gm);
  ghostify(sp, gm);
  return h;
}

/** A dome of glyph light (the Ancestral Ward). */
export function wardDome(scene: Scene, core: Core, at: Vector3, r: number): Mesh {
  const C = new Color(CORES[core].glow);
  const mat = new ShaderMaterial({
    uniforms: { glyph: { value: glyphTex(1) }, col: { value: new Vector3(C.r, C.g, C.b) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vY;
      void main() { vUv = uv; vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D glyph; uniform vec3 col; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vY;
      void main() {
        float fr = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
        float g = texture2D(glyph, vUv * vec2(16.0, 6.0)).r;
        float a = fr * 1.1 + g * (0.12 + fr * 0.8);
        a *= smoothstep(-0.02, 0.15, vY);
        gl_FragColor = vec4(col * a * 1.6, a);
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const m = new Mesh(new SphereGeometry(r, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  m.position.copy(at);
  scene.add(m);
  return m;
}

/** A jagged bolt from a to b with branches (thin glowing tubes). */
export function bolt(scene: Scene, mat: Material, a: Vector3, b: Vector3, seed: number, jag = 0.25, r = 0.012, branches = 3): void {
  reseed(seed);
  const make = (p0: Vector3, p1: Vector3, n: number, rad: number, depth: number) => {
    const pts: Vector3[] = [p0.clone()];
    const d = p1.clone().sub(p0);
    const len = d.length();
    for (let i = 1; i < n; i++) {
      const t = i / n;
      pts.push(p0.clone().addScaledVector(d, t).add(new Vector3((rnd() - 0.5) * jag * len * 0.15, (rnd() - 0.5) * jag * len * 0.05, (rnd() - 0.5) * jag * len * 0.15)));
    }
    pts.push(p1.clone());
    scene.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(pts, false, "catmullrom", 0.1), n * 6, rad, 5), mat));
    if (depth < 2)
      for (let k = 0; k < (depth === 0 ? branches : 1); k++) {
        const i = 2 + Math.floor(rnd() * (n - 3));
        const from = pts[i];
        const to = from.clone().add(new Vector3((rnd() - 0.5) * len * 0.4, -len * (0.1 + rnd() * 0.25), (rnd() - 0.5) * len * 0.4));
        make(from, to, 8, rad * 0.5, depth + 1);
      }
  };
  make(a, b, 18, r, 0);
}

export { Quaternion, mythMats as _mm };
