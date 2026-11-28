// Grass, close to (v6 max, 3.3/3.4: "the mangrove's stones, river and grass", the v4 forest's meadow). Tufts of
// blades on the grass ground round the camera: two crossed cards each, a canvas of blades, cut out.
//
//   where     the grass ground only (the layout's groundAt), where nothing stands (space.topNear), not in
//             standing water; the forest's floor thicker, the savanna's thinner and drier
//   when      a cell's tufts are made the first time the camera comes near it (a few hundred tests: about a
//             millisecond), one cell a frame, and dropped again far off: the world's build pays nothing
//   the look  each tuft its own size, turn and green (drier where the noise says so); lit as the ground is (the
//             normals point up); v9: tapered, shaded blades, three bending cards, the shared wind's gusts;
//             far off they sink into the ground instead of popping out
//   tiers     High: a tuft every 1.7 m, out to 60 m; Medium: every 2.4 m, out to 42 m; Low: none

import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { Space } from "../../game/core/space";
import type { TierSpec } from "../../graphics/tiers";
import { inPond, type OpenLayout } from "./naija";
import { patchField } from "./patches";

const CELL = 50;

/**
 * v9 (the owner: "re-design the grasses to look very realistic"): blades as tapered, curved leaves (not strokes),
 * each shaded from a dark, cool base to a lighter, warmer tip with a pale midrib; three greens and a few dry,
 * straw-coloured blades; now and then a seed head. 256 px, drawn once.
 */
function bladeTexture(): CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const greens = [
    [62, 92, 38],
    [84, 114, 48],
    [104, 128, 58],
  ];
  // Back blades first (darker), front ones last.
  for (let i = 0; i < 120; i++) {
    const back = i < 50;
    const x = 10 + rnd() * (S - 20);
    const h = (back ? 0.45 : 0.55) * S + rnd() * 0.4 * S;
    const w = 2.2 + rnd() * 3.4;
    const lean = (rnd() - 0.5) * 0.5 * h;
    const dry = rnd() < 0.12;
    const base = dry ? [150, 132, 78] : greens[Math.floor(rnd() * 3)];
    const k = back ? 0.62 : 0.85 + rnd() * 0.25;
    const tx = x + lean;
    const ty = S - h;
    const grad = g.createLinearGradient(0, S, 0, ty);
    const rgb = (m: number, add: number[] = [0, 0, 0]) => `rgb(${Math.round(base[0] * k * m + add[0])},${Math.round(base[1] * k * m + add[1])},${Math.round(base[2] * k * m + add[2])})`;
    grad.addColorStop(0, rgb(0.45));
    grad.addColorStop(0.55, rgb(1));
    grad.addColorStop(1, rgb(1.18, dry ? [12, 10, 4] : [14, 12, -4]));
    g.fillStyle = grad;
    // A leaf: wide at the root, tapering to a point, its spine bowed by the lean.
    const mx = x + lean * 0.35;
    const my = S - h * 0.55;
    g.beginPath();
    g.moveTo(x - w, S);
    g.quadraticCurveTo(mx - w * 0.7, my, tx, ty);
    g.quadraticCurveTo(mx + w * 0.7, my, x + w, S);
    g.closePath();
    g.fill();
    // The midrib: a pale hairline up the middle.
    g.strokeStyle = `rgba(220,230,170,${back ? 0.08 : 0.18})`;
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(x, S);
    g.quadraticCurveTo(mx, my, tx, ty + 4);
    g.stroke();
    // Now and then a seed head on a thin stem.
    if (!back && rnd() < 0.07) {
      g.fillStyle = `rgb(${168 + Math.round(rnd() * 30)},${150 + Math.round(rnd() * 20)},${96})`;
      for (let s2 = 0; s2 < 7; s2++) {
        g.beginPath();
        g.ellipse(tx + (rnd() - 0.5) * 3, ty + s2 * 3.2, 1.6, 2.6, lean * 0.004, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Three cards in a star (any view sees two faces), each in three rows so the wind can bend it into a curve. */
function tuftGeometry(): BufferGeometry {
  const a = new PlaneGeometry(1.4, 0.62, 1, 3).translate(0, 0.31, 0);
  const b = a.clone().rotateY(Math.PI / 3);
  const c = a.clone().rotateY((2 * Math.PI) / 3);
  const g = mergeGeometries([a, b, c])!;
  // Lit as the ground under it: every normal up.
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  g.setAttribute("normal", new Float32BufferAttribute(n.array as Float32Array, 3));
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
    const map = bladeTexture();
    const m = spec.pbr ? new MeshStandardMaterial({ map, alphaTest: 0.45, side: DoubleSide, roughness: 0.95 }) : new MeshLambertMaterial({ map, alphaTest: 0.45, side: DoubleSide });
    const reach = this.reach;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vGTip;" + WIND_GLSL).replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          // Far off, the tuft sinks into the ground (no popping at the edge of the reach).
          float far = 1.0 - smoothstep(${(reach * 0.65).toFixed(1)}, ${reach.toFixed(1)}, distance(org.xz, cameraPosition.xz));
          transformed.y *= far;
          float tip = clamp(position.y / 0.62, 0.0, 1.0);
          vGTip = tip;
          // v9: bent by the shared wind: a curve (tip squared), the blade a little lower as it leans.
          vec2 bend = windBend(org.xz, uTime) * tip * tip;
          // World xz → the tuft's own axes (it is only turned and scaled).
          mat4 mi = modelMatrix * instanceMatrix;
          vec2 ax = vec2(mi[0].x, mi[0].z);
          vec2 az = vec2(mi[2].x, mi[2].z);
          transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
          transformed.y -= dot(bend, bend) * 0.9 * tip / max(1e-3, length(vec2(mi[1].y, 0.0)));
        }`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vGTip;")
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= 0.42 + 0.58 * vGTip;\n        diffuseColor.rgb += vec3(0.035, 0.04, 0.0) * vGTip * vGTip;")
        // Lit as the ground is, whichever side of the card faces you (a back face would flip it down: black).
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
    };
    m.customProgramCacheKey = () => `grass3:${reach}`;
    this.mat = m;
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
      im.setMatrixAt(k, _m.compose(_p.set(px, 0, pz), _q, _s.set(s, s * (0.8 + lush * 0.6), s)));
      // Lush green to dry straw.
      const dry = Math.min(1, Math.max(0, (0.55 - lush) * 2.2));
      im.setColorAt(k, _c.setRGB(0.9 + dry * 0.3, 0.95 - dry * 0.1, 0.75 - dry * 0.25));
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
