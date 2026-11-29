// Dev only (operator bake): the outfit-as-body mesh. Each part is a sweep of rings along its
// bones; every ring vertex is a ray from the bone out to the part's field (sdf.ts), so the
// surface is the sculpt, with clean quads, UVs in metres and skin weights from where it sits.
// Nothing is built under the clothes: the suit, the gloves, the boots and the head are the body.

import { surfaceNet } from "./nets";
import { buildArmour } from "./armour";
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Uint32BufferAttribute } from "three";
import { BONE_INDEX, BONES, type BoneName } from "../../../src/world/human/skeleton";
import { EYES, EYE_R, HEAD_C, P, REST, armField, cone, ell, footField, grad, head, legField, lerp3, shaftField, smin, torso, v, type Field, type Vec } from "./sdf";

export type Mat = "suit" | "skin" | "glove" | "boot" | "eye" | "gold" | "bronze" | "strap" | "beads" | "flap" | "veil" | "wood" | "iron";
export const MATS: Mat[] = ["suit", "skin", "glove", "boot", "eye", "gold", "bronze", "strap", "beads", "flap", "veil", "wood", "iron"];

export type W = [BoneName, number][];

/** Shading zone per part (materials.ts): 0 torso, 1 arm, 2 leg, 3 boot, 4 glove, 5 head, 6 eye. */
export const ZONE: Record<string, number> = { torso: 0, arm: 1, leg: 2, shaft: 3, boot: 3, palm: 4, finger: 4, head: 5, eye: 6 };
function zoneOf(name: string): number {
  if (name.startsWith("arm")) return 1;
  if (name.startsWith("leg")) return 2;
  if (name.startsWith("shaft") || name.startsWith("foot") || name.startsWith("boot")) return 3;
  if (name.startsWith("palm") || /^(thumb|index|middle|ring|pinky)/.test(name)) return 4;
  if (name === "head") return 5;
  if (name.startsWith("eye")) return 6;
  return 0;
}

export interface Part {
  name: string;
  mat: Mat;
  zone?: number;
  pos: number[];
  nrm: number[];
  uv: number[];
  si: number[];
  sw: number[];
  idx: number[];
}

export function newPart(name: string, mat: Mat): Part {
  return { name, mat, pos: [], nrm: [], uv: [], si: [], sw: [], idx: [] };
}

export function pushV(pt: Part, p: Vec, n: Vec, uv: [number, number], w: W): void {
  pt.pos.push(...p);
  pt.nrm.push(...n);
  pt.uv.push(...uv);
  // the 4 strongest, normalised
  const s = [...w].filter((e) => e[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = s.reduce((a, e) => a + e[1], 0) || 1;
  for (let i = 0; i < 4; i++) {
    pt.si.push(s[i] ? BONE_INDEX[s[i][0]] : 0);
    pt.sw.push(s[i] ? s[i][1] / sum : 0);
  }
}

export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const len = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const nrm = (a: Vec): Vec => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mad = (a: Vec, d: Vec, t: number): Vec => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** From c along d, the distance to the field's surface (c inside). */
export function cast(f: Field, c: Vec, d: Vec, rmax = 0.4): number {
  let r0 = 0, r1 = 0;
  const step = 0.0025;
  if (f(c[0], c[1], c[2]) > 0) return 0.002;
  for (r1 = step; r1 < rmax; r1 += step) {
    const p = mad(c, d, r1);
    if (f(p[0], p[1], p[2]) > 0) break;
    r0 = r1;
  }
  for (let i = 0; i < 14; i++) {
    const m = (r0 + r1) / 2;
    const p = mad(c, d, m);
    if (f(p[0], p[1], p[2]) > 0) r1 = m;
    else r0 = m;
  }
  return (r0 + r1) / 2;
}

interface SweepOpts {
  name: string;
  mat: Mat;
  field: Field;
  path: Vec[];
  /** Rings per metre of path. */
  density: number;
  around: number;
  /** The direction θ = 0 faces (projected off the axis). */
  front: Vec;
  capStart?: number;
  capEnd?: number;
  weights: (p: Vec, t: number) => W;
}

/** Sweep rings along a polyline, each vertex cast onto the field; optional rounded caps. */
export function sweep(o: SweepOpts): Part {
  const pt = newPart(o.name, o.mat);
  // resample the path evenly
  const segs: number[] = [0];
  for (let i = 1; i < o.path.length; i++) segs.push(segs[i - 1] + len(sub(o.path[i], o.path[i - 1])));
  const total = segs.at(-1)!;
  const nRings = Math.max(2, Math.round(total * o.density));
  const at = (s: number): [Vec, Vec] => {
    let i = 1;
    while (i < segs.length - 1 && segs[i] < s) i++;
    const t = (s - segs[i - 1]) / (segs[i] - segs[i - 1] || 1);
    const c = lerp3(o.path[i - 1], o.path[i], Math.min(1, Math.max(0, t)));
    // smoothed tangent
    const e = 0.02;
    const a = s - e < 0 ? o.path[0] : at0(s - e), b = s + e > total ? o.path.at(-1)! : at0(s + e);
    return [c, nrm(sub(b, a))];
  };
  function at0(s: number): Vec {
    let i = 1;
    while (i < segs.length - 1 && segs[i] < s) i++;
    const t = (s - segs[i - 1]) / (segs[i] - segs[i - 1] || 1);
    return lerp3(o.path[i - 1], o.path[i], Math.min(1, Math.max(0, t)));
  }
  const rings: { c: Vec; dirs: Vec[]; s: number }[] = [];
  const frame = (T: Vec): [Vec, Vec] => {
    let u = sub(o.front, mad([0, 0, 0], T, dot(o.front, T)));
    u = nrm(u);
    return [u, cross(T, u)];
  };
  const ringDirs = (T: Vec, tilt: number): Vec[] => {
    const [u, w] = frame(T);
    const out: Vec[] = [];
    for (let j = 0; j < o.around; j++) {
      const th = Math.PI + (j / o.around) * Math.PI * 2; // the UV seam faces away from `front`
      const r: Vec = [u[0] * Math.cos(th) + w[0] * Math.sin(th), u[1] * Math.cos(th) + w[1] * Math.sin(th), u[2] * Math.cos(th) + w[2] * Math.sin(th)];
      out.push(nrm(mad(mad([0, 0, 0], r, Math.cos(tilt)), T, Math.sin(tilt))));
    }
    return out;
  };
  const capRings = (n: number, end: boolean) => {
    const s = end ? total : 0;
    const [c, T0] = at(s);
    const T: Vec = end ? T0 : [-T0[0], -T0[1], -T0[2]];
    const list: { c: Vec; dirs: Vec[]; s: number }[] = [];
    for (let k = 1; k <= n; k++) {
      const tilt = (k / n) * (Math.PI / 2) * 0.999;
      list.push({ c, dirs: ringDirs(end ? T : T0, end ? tilt : -tilt), s });
    }
    return end ? list : list.reverse();
  };
  if (o.capStart) rings.push(...capRings(o.capStart, false));
  for (let i = 0; i <= nRings; i++) {
    const s = (i / nRings) * total;
    const [c, T] = at(s);
    rings.push({ c, dirs: ringDirs(T, 0), s });
  }
  if (o.capEnd) rings.push(...capRings(o.capEnd, true));

  // vertices (a seam column duplicated for the UVs)
  let vAcc = 0;
  let prev: Vec[] | null = null;
  for (const ring of rings) {
    const pts = ring.dirs.map((d) => mad(ring.c, d, cast(o.field, ring.c, d)));
    if (prev) {
      let m = 0;
      for (let j = 0; j < pts.length; j++) m += len(sub(pts[j], prev[j]));
      vAcc += m / pts.length;
    }
    prev = pts;
    let uAcc = 0;
    const per: number[] = [0];
    for (let j = 1; j <= pts.length; j++) {
      uAcc += len(sub(pts[j % pts.length], pts[j - 1]));
      per.push(uAcc);
    }
    for (let j = 0; j <= pts.length; j++) {
      const p = pts[j % pts.length];
      pushV(pt, p, grad(o.field, p[0], p[1], p[2]), [per[j], vAcc], o.weights(p, ring.s / total));
    }
  }
  const stride = o.around + 1;
  // wind the quads so they face out (a sweep down a limb turns its frame the other way round)
  const mid = Math.floor(rings.length / 2);
  const P3 = (k: number): Vec => [pt.pos[k * 3], pt.pos[k * 3 + 1], pt.pos[k * 3 + 2]];
  const a0 = mid * stride, fnm = cross(sub(P3(a0 + stride), P3(a0)), sub(P3(a0 + 1), P3(a0)));
  const outward = sub(P3(a0), rings[mid].c);
  const out = dot(fnm, outward) > 0;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < o.around; j++) {
      const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      if (out) pt.idx.push(a, c, b, b, c, d);
      else pt.idx.push(a, b, c, b, d, c);
    }
  }
  return pt;
}

// ── Weights ──────────────────────────────────────────────────────────────────

const ry = (b: BoneName) => REST[b].y;

export function torsoW(p: Vec): W {
  const y = p[1];
  const knots: [number, BoneName][] = [
    [ry("hips"), "hips"],
    [ry("spine") + 0.02, "spine"],
    [ry("chest"), "chest"],
    [ry("neck") + 0.02, "neck"],
    [ry("head"), "head"],
  ];
  let w: W = [[knots[0][1], 1]];
  for (let i = 1; i < knots.length; i++) {
    const [y0, b0] = knots[i - 1], [y1, b1] = knots[i];
    if (y >= y0 && y < y1) {
      const t = smooth(0, 1, (y - y0) / (y1 - y0));
      w = [[b0, 1 - t], [b1, t]];
    } else if (y >= y1 && i === knots.length - 1) w = [[b1, 1]];
  }
  // shoulders: the clavicle and the arm take the top outside of the chest
  const side = p[0] > 0 ? "L" : "R";
  const sh = smooth(0.095, 0.155, Math.abs(p[0])) * smooth(1.27, 1.34, y);
  if (sh > 0) {
    w = w.map(([b, x]) => [b, x * (1 - sh)] as [BoneName, number]);
    const arm = smooth(0.16, 0.19, Math.abs(p[0]));
    w.push([`clav${side}` as BoneName, sh * (1 - arm * 0.6)], [`upperArm${side}` as BoneName, sh * arm * 0.6]);
  }
  // hips into the thighs
  const legShare = smooth(0.93, 0.85, y) * smooth(0.02, 0.08, Math.abs(p[0])) * 0.5;
  if (legShare > 0) {
    w = w.map(([b, x]) => [b, x * (1 - legShare)] as [BoneName, number]);
    w.push([`thigh${side}` as BoneName, legShare]);
  }
  return w;
}

export function chainW(p: Vec, bones: BoneName[], blend: number): W {
  // the bone segment the point sits along, blended across its joints
  const js = bones.map((b) => v(REST[b]));
  let best = 0, bestT = 0, bestD = 1e9;
  for (let i = 0; i < js.length - 1; i++) {
    const a = js[i], b = js[i + 1];
    const ab = sub(b, a);
    const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / dot(ab, ab)));
    const d = len(sub(p, mad(a, ab, t)));
    if (d < bestD) [best, bestT, bestD] = [i, t, d];
  }
  const segLen = len(sub(js[best + 1], js[best]));
  const along = bestT * segLen;
  const w: W = [[bones[best], 1]];
  if (best + 1 < bones.length - 1 && segLen - along < blend) {
    const t = 0.5 * smooth(blend, 0, segLen - along);
    w[0][1] = 1 - t;
    w.push([bones[best + 1], t]);
  }
  if (best > 0 && along < blend) {
    const t = 0.5 * smooth(blend, 0, along);
    w[0][1] -= t;
    w.push([bones[best - 1], t]);
  }
  if (best === bones.length - 2 && bestT >= 1) return [[bones[best + 1], 1]];
  return w;
}

// ── The parts ────────────────────────────────────────────────────────────────

export async function buildForm(q = 1): Promise<Part[]> {
  const parts: Part[] = [];
  const D = (n: number) => Math.round(n * q);
  // Torso: up the spine from the crotch to the jaw line (the head part takes over inside the rings).
  parts.push(
    sweep({
      name: "torso",
      mat: "suit",
      field: torso,
      path: [[0, 0.83, -0.012], [0, 0.95, -0.012], [0, 1.1, 0], [0, 1.25, -0.01], [0, 1.4, -0.016], [0, 1.47, -0.008]],
      density: D(150),
      around: D(96),
      front: [0, 0, 1],
      capStart: D(6),
      weights: torsoW,
    }),
  );
  for (const s of [1, -1] as const) {
    const L = s === 1 ? "L" : "R";
    const bones = [`clav${L}`, `upperArm${L}`, `foreArm${L}`, `hand${L}`] as BoneName[];
    const S = v(REST[`upperArm${L}`]), E = v(REST[`foreArm${L}`]), Wr = v(REST[`hand${L}`]);
    parts.push(
      sweep({
        name: `arm${L}`,
        mat: "suit",
        field: armField(s),
        path: [mad(S, nrm(sub(S, E)), -0.01), E, mad(Wr, nrm(sub(Wr, E)), 0.008)],
        density: D(170),
        around: D(48),
        front: [0, 0, 1],
        capStart: D(5),
        weights: (p) => chainW(p, bones, 0.05),
      }),
    );
    const Hp = v(REST[`thigh${L}`]), K = v(REST[`shin${L}`]), A = v(REST[`foot${L}`]);
    const lb = ["hips", `thigh${L}`, `shin${L}`, `foot${L}`] as BoneName[];
    parts.push(
      sweep({
        name: `leg${L}`,
        mat: "suit",
        field: legField(s),
        path: [[Hp[0] * 0.9, Hp[1] + 0.0, Hp[2] - 0.006], Hp, lerp3(K, A, 0.12)],
        density: D(150),
        around: D(56),
        front: [0, 0, 1],
        weights: (p) => {
          const w = chainW(p, lb.slice(1), 0.06);
          const top = smooth(Hp[1] - 0.06, Hp[1] + 0.02, p[1]) * 0.6;
          return top > 0 ? [...w.map(([b, x]) => [b, x * (1 - top)] as [BoneName, number]), ["hips", top]] : w;
        },
      }),
    );
    parts.push(
      sweep({
        name: `shaft${L}`,
        mat: "boot",
        field: shaftField(s),
        path: [lerp3(K, A, 0.06), [A[0], 0.115, A[2] - 0.006]],
        density: D(150),
        around: D(56),
        front: [0, 0, 1],
        weights: (p) => chainW(p, lb.slice(1), 0.06),
      }),
    );
    // the boot's foot: one closed surface (surface nets) from the sole up into the shaft
    parts.push(await bootFoot(s, q));
    parts.push(...hand(s, q));
  }
  parts.push(await headPart(q), ...eyes(q), veil(q));
  parts.push(...buildArmour(q));
  return parts;
}

/** The boot below the ankle: the foot and the shaft's end, one closed surface on a flat sole. */
async function bootFoot(s: 1 | -1, q: number): Promise<Part> {
  const L = s === 1 ? "L" : "R";
  const A = v(REST[`foot${L}`]);
  const foot = footField(s), shaft = shaftField(s);
  const top = 0.15;
  const f: Field = (x, y, z) => Math.max(Math.min(foot(x, y, z), Math.max(shaft(x, y, z) + 0.003, y - top)), -y, y - top);
  const net = await surfaceNet(f, [A[0] - 0.07, -0.004, A[2] - 0.1], [A[0] + 0.07, top + 0.004, A[2] + 0.24], 0.0016 / Math.sqrt(Math.min(1, q * 1.4)), Math.round(4200 * Math.pow(q, 1.6)), Math.min(0.03, 0.0003 / (q * q)));
  const pt = newPart(`boot${L}`, "boot");
  for (let i = 0; i < net.pos.length / 3; i++) {
    const p: Vec = [net.pos[i * 3], net.pos[i * 3 + 1], net.pos[i * 3 + 2]];
    const t = smooth(A[2] + 0.1, A[2] + 0.15, p[2]);
    const up = smooth(0.09, 0.14, p[1]);
    const w: W = [[`foot${L}` as BoneName, (1 - t) * (1 - up)], [`toe${L}` as BoneName, t * (1 - up)], [`shin${L}` as BoneName, up]];
    pushV(pt, p, [net.nrm[i * 3], net.nrm[i * 3 + 1], net.nrm[i * 3 + 2]], [p[0], p[2]], w);
  }
  pt.idx = Array.from(net.idx);
  return pt;
}

/** The gloved hand: a palm and five three-joint fingers. */
function hand(s: 1 | -1, q: number): Part[] {
  const L = s === 1 ? "L" : "R";
  const Wr = v(REST[`hand${L}`]);
  const palmC: Vec = [Wr[0] + s * 0.002, Wr[1] - P.palm * 0.5, Wr[2] + 0.002];
  const k1 = (f: string) => v(REST[`${f}1${L}` as BoneName]);
  const iK = k1("index"), pK = k1("pinky"), mK = k1("middle"), tB = v(REST[`thumb1${L}`]);
  const palmF: Field = (x, y, z) => {
    let d = ell(x, y, z, palmC, [0.0135, P.palm * 0.52, 0.036]);
    d = smin(d, cone(x, y, z, [Wr[0], Wr[1] - 0.004, Wr[2] + 0.002], mK, 0.022, 0.013), 0.02);
    d = smin(d, cone(x, y, z, iK, pK, 0.0115, 0.0098), 0.012); // knuckle row
    d = smin(d, ell(x, y, z, lerp3(tB, palmC, 0.45), [0.016, 0.022, 0.016]), 0.015); // thenar
    return d;
  };
  const out: Part[] = [
    sweep({
      name: `palm${L}`,
      mat: "glove",
      field: palmF,
      path: [[Wr[0], Wr[1] + 0.006, Wr[2]], [palmC[0], palmC[1] - P.palm * 0.42, palmC[2]]],
      density: Math.round(500 * q),
      around: Math.round(40 * q),
      front: [0, 0, 1],
      capEnd: Math.round(4 * q),
      weights: (p) => [[`hand${L}` as BoneName, 1]],
    }),
  ];
  for (const f of ["thumb", "index", "middle", "ring", "pinky"]) {
    const j = [1, 2, 3].map((k) => v(REST[`${f}${k}${L}` as BoneName]));
    const tip = mad(j[2], nrm(sub(j[2], j[1])), len(sub(j[2], j[1])) * 0.85);
    const r = f === "thumb" ? 0.0105 : f === "pinky" ? 0.0078 : 0.0088;
    const path = [j[0], j[1], j[2], tip];
    const bones = [1, 2, 3].map((k) => `${f}${k}${L}`) as BoneName[];
    const field: Field = (x, y, z) => {
      let d = 1e9;
      for (let i = 0; i < 3; i++) {
        const a = path[i], b = path[i + 1];
        const ab = sub(b, a), pa: Vec = [x - a[0], y - a[1], z - a[2]];
        const t = Math.min(1, Math.max(0, dot(pa, ab) / dot(ab, ab)));
        const rr = r * (1 - 0.12 * (i + t)) * (1 + 0.08 * Math.cos((i + t) * Math.PI * 2)); // knuckle swell
        d = Math.min(d, len(sub(pa, mad([0, 0, 0], ab, t))) - rr);
      }
      return d;
    };
    out.push(
      sweep({
        name: `${f}${L}`,
        mat: "glove",
        field,
        path,
        density: Math.round(400 * q),
        around: Math.round(14 * q),
        front: [0, 0, 1],
        capEnd: Math.round(3 * q),
        weights: (p) => chainW(p, [...bones, bones[2]], 0.012),
      }),
    );
  }
  return out;
}

/** The shaved head: the head field meshed by surface nets (lids, sockets and nostrils need it), cut
 *  flat inside the neck rings, then simplified where it is flat. UVs: a spherical lens. */
async function headPart(q: number): Promise<Part> {
  const pt = newPart("head", "skin");
  const cut = P.neckBaseY - 0.03;
  const f: Field = (x, y, z) => Math.max(head(x, y, z), cut - y);
  const net = await surfaceNet(f, [-0.09, cut - 0.006, -0.125], [0.09, P.headY + 0.125, 0.125], 0.0013 / Math.sqrt(Math.min(1, q * 1.4)), Math.round(32000 * Math.pow(q, 1.6)), Math.min(0.03, 0.0003 / (q * q)));
  for (let i = 0; i < net.pos.length / 3; i++) {
    const p: Vec = [net.pos[i * 3], net.pos[i * 3 + 1], net.pos[i * 3 + 2]];
    const d = nrm(sub(p, HEAD_C));
    const w: W = p[1] < P.headBaseY ? [["neck", smooth(P.headBaseY, P.neckBaseY, p[1])], ["head", 1 - smooth(P.headBaseY, P.neckBaseY, p[1])]] : [["head", 1]];
    pushV(pt, p, [net.nrm[i * 3], net.nrm[i * 3 + 1], net.nrm[i * 3 + 2]], [0.5 + Math.atan2(d[0], d[2]) / (2 * Math.PI), 0.5 + Math.asin(d[1]) / Math.PI], w);
  }
  pt.idx = Array.from(net.idx);
  return pt;
}

function eyes(q: number): Part[] {
  return EYES.map((e, k) => {
    const pt = newPart(k ? "eyeR" : "eyeL", "eye");
    const lat = Math.round(16 * q), lon = Math.round(24 * q);
    for (let i = 0; i <= lat; i++)
      for (let j = 0; j <= lon; j++) {
        const a = (i / lat) * Math.PI, b = (j / lon) * Math.PI * 2;
        // pole facing forward (+Z): the iris sits at u ≈ the pole
        const d: Vec = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)];
        pushV(pt, mad(e, d, EYE_R - 0.0005), d, d[2] > 0 ? [0.5 + 0.5 * d[0], 0.5 + 0.5 * d[1]] : [0.02, 0.02], [[k ? "eyeR" : "eyeL", 1]]);
      }
    const stride = lon + 1;
    for (let i = 0; i < lat; i++)
      for (let j = 0; j < lon; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        pt.idx.push(a, c, b, b, c, d);
      }
    return pt;
  });
}

/** The veil: strands of seed beads hung from a beaded band just under the eyes, ear to ear,
 *  falling over the nose and chin to the neck rings (a single sheet; the strands are cut in the
 *  shader). Each column hangs from the face's most forward point above it. */
function veil(q: number): Part {
  const pt = newPart("veil", "veil");
  pt.zone = 13;
  const hy = P.headY;
  const nu = Math.round(72 * q), nv = Math.round(40 * q);
  const half = 1.42;
  const cols: Vec[][] = [];
  for (let i = 0; i <= nu; i++) {
    const ph = (i / nu - 0.5) * 2 * half;
    const d: Vec = [Math.sin(ph), 0, Math.cos(ph)];
    const e = Math.abs(ph) / half;
    const yTop = hy - 0.006 + 0.004 * e * e;
    const yBot = hy - 0.135 + 0.06 * Math.pow(e, 1.5);
    let r = 0;
    const col: Vec[] = [];
    for (let j = 0; j <= nv; j++) {
      const y = yTop + (yBot - yTop) * (j / nv);
      const c: Vec = [0, y, -0.006];
      const surf = cast(head, c, d, 0.25) + 0.0035;
      r = j === 0 ? surf : Math.max(surf, r - 0.0006);
      col.push(mad(c, d, r));
    }
    cols.push(col);
  }
  // UVs in metres: across along the top band, down along each column
  const across: number[] = [0];
  for (let i = 1; i <= nu; i++) across.push(across[i - 1] + len(sub(cols[i][0], cols[i - 1][0])));
  for (let i = 0; i <= nu; i++) {
    let down = 0;
    for (let j = 0; j <= nv; j++) {
      if (j) down += len(sub(cols[i][j], cols[i][j - 1]));
      const p = cols[i][j];
      const tU = sub(cols[Math.min(nu, i + 1)][j], cols[Math.max(0, i - 1)][j]);
      const tV = sub(cols[i][Math.min(nv, j + 1)], cols[i][Math.max(0, j - 1)]);
      let n = nrm(cross(tV, tU));
      if (dot(n, sub(p, [0, p[1], 0])) < 0) n = [-n[0], -n[1], -n[2]];
      const w: W = [["head", 1 - 0.5 * smooth(0.0, 1.0, j / nv)], ["neck", 0.5 * smooth(0.0, 1.0, j / nv)]];
      pushV(pt, p, n, [across[i], down], w);
    }
  }
  const stride = nv + 1;
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * stride + j, b = a + stride, c = a + 1, d = b + 1;
      pt.idx.push(a, b, c, b, d, c);
    }
  return pt;
}

/** Merge parts into one geometry, a group per material (MATS order). */
export function merge(parts: Part[]): { geometry: BufferGeometry; tris: Record<string, number> } {
  const pos: number[] = [], nr: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [], zn: number[] = [], idx: number[] = [];
  const g = new BufferGeometry();
  const tris: Record<string, number> = {};
  for (let m = 0; m < MATS.length; m++) {
    const start = idx.length;
    for (const pt of parts.filter((p) => p.mat === MATS[m])) {
      const base = pos.length / 3;
      pos.push(...pt.pos);
      nr.push(...pt.nrm);
      uv.push(...pt.uv);
      si.push(...pt.si);
      sw.push(...pt.sw);
      const z = pt.zone ?? zoneOf(pt.name);
      for (let i = 0; i < pt.pos.length / 3; i++) zn.push(z);
      for (const i of pt.idx) idx.push(i + base);
      tris[pt.name] = pt.idx.length / 3;
    }
    if (idx.length > start) g.addGroup(start, idx.length - start, m);
  }
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nr, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  g.setAttribute("zone", new Float32BufferAttribute(zn, 1));
  g.setIndex(pos.length / 3 > 65535 ? new Uint32BufferAttribute(idx, 1) : new Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return { geometry: g, tris };
}

export { BONES };
