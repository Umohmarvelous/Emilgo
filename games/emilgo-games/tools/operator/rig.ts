// The archer's rig (dev only; not the game's skeleton). From the fitted joints (rigfit.ts) it builds
// a full character skeleton — core, twist bones, fingers, breasts, jaw, a dreadlock ponytail and the
// skirt as physics-style chains, weapon and IK sockets — skins the sculpt to it, then poses her out
// of the archer stance into a standing rest pose that matches the game's (arms hanging, palms in,
// facing +z), so the game's motion-captured clips drive her core bones directly.
//   tsx tools/operator/rig.ts [hero|lod0|lod1]  → dev/operator/out/archer-rig-<lod>.json
import { readFileSync, writeFileSync } from "node:fs";
import { PROPORTIONS, restPositions, type BoneName } from "../../src/world/human/skeleton";
import { GUESS, type V } from "./rigfit";

const LOD = process.argv[2] ?? "hero";
const J0 = JSON.parse(readFileSync("dev/operator/rig/joints.json", "utf8")) as Record<string, V>;
const J: Record<string, V> = { ...GUESS, ...J0 };

// ── Vector helpers ───────────────────────────────────────────────────────────
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const perp = (v: V, axis: V): V => nrm(sub(v, mul(axis, dot(v, axis))));
type M3 = number[]; // row-major 3x3
const mat = (x: V, y: V, z: V): M3 => [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; // columns x,y,z
const mmul = (a: M3, b: M3): M3 => { const r: M3 = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return r; };
const mT = (a: M3): M3 => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const mv = (a: M3, v: V): V => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]];
const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** A frame whose x axis is `d` and whose y axis is `s` made perpendicular. */
const frame = (d: V, s: V): M3 => { const x = nrm(d), y = perp(s, x), z = cross(x, y); return mat(x, y, z); };
/** Minimal rotation taking unit a to unit b. */
function rotBetween(a: V, b: V): M3 {
  const v = cross(a, b), c = dot(a, b);
  if (c < -0.9999) { const ax = perp([0, 0, 1], a); return axisAngle(ax, Math.PI); }
  const k = 1 / (1 + c);
  return [v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1], v[1] * v[0] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0], v[2] * v[0] * k - v[1], v[2] * v[1] * k + v[0], v[2] * v[2] * k + c];
}
function axisAngle(a: V, t: number): M3 {
  const [x, y, z] = nrm(a), c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}

// ── The mesh ─────────────────────────────────────────────────────────────────
const MJ = JSON.parse(readFileSync(`dev/operator/out/archer-${LOD}.json`, "utf8"));
const P = new Float32Array(Uint8Array.from(Buffer.from(MJ.pos, "base64")).buffer);
const IDX = new Uint32Array(Uint8Array.from(Buffer.from(MJ.idx, "base64")).buffer);
const NV = P.length / 3;
const vp = (i: number): V => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
const nbr: number[][] = Array.from({ length: NV }, () => []);
for (let t = 0; t < IDX.length; t += 3) for (let k = 0; k < 3; k++) { const a = IDX[t + k], b = IDX[t + ((k + 1) % 3)]; nbr[a].push(b); nbr[b].push(a); }
for (let i = 0; i < NV; i++) nbr[i] = [...new Set(nbr[i])];

// ── Bones ────────────────────────────────────────────────────────────────────
export interface Bone { name: string; parent: string | null; pos: V; tail?: V; r?: number; deform: boolean; kind: string }
const bones: Bone[] = [];
const B = (name: string, parent: string | null, pos: V, o: Partial<Bone> = {}) => bones.push({ name, parent, pos, deform: true, kind: "core", ...o });

// facing of hips, chest, head (for the jaw, breasts, and the rest-pose targets)
const up: V = [0, 1, 0];
const hipL = J.thigh_l, hipR = J.thigh_r;
const pelvisFace = nrm(cross(perp(sub(hipL, hipR), up), up));
const chestFace = nrm(cross(perp(sub(J.upperarm_l, J.upperarm_r), up), up));
// the head's facing: the direction of the face's farthest points (the nose) at y ≈ eyes-to-nose
let headFace: V = [0, 0, 1];
{
  const hc: V = [J.head[0], J.head[1] + 0.07, J.head[2]];
  let best = -1;
  for (let a = 0; a < 72; a++) {
    const th = (a / 72) * Math.PI * 2, d: V = [Math.sin(th), 0, Math.cos(th)];
    let far = 0;
    for (let i = 0; i < NV; i++) {
      const p = vp(i);
      if (Math.abs(p[1] - (hc[1] - 0.01)) > 0.012) continue;
      const q = sub(p, hc), along = dot(q, d);
      if (along > far && len(sub(q, mul(d, along))) < 0.01) far = along;
    }
    if (far > best && far < 0.16) { best = far; headFace = d; }
  }
}
const root: V = [J.pelvis[0], 0, J.pelvis[2]];
B("root", null, root, { kind: "root", deform: false });
B("pelvis", "root", J.pelvis, { r: 0.13 });
B("spine01", "pelvis", J.spine01, { r: 0.12 });
B("spine02", "spine01", J.spine02, { r: 0.12 });
B("spine03", "spine02", J.spine03, { r: 0.13 });
B("chest", "spine03", J.chest, { r: 0.13 });
B("neck01", "chest", J.neck01, { r: 0.06 });
B("neck02", "neck01", J.neck02, { r: 0.055 });
B("head", "neck02", J.head, { r: 0.095, tail: J.headTop });
const jawPos = add(add(J.head, mul(headFace, 0.02)), [0, 0.0, 0]);
B("jaw", "head", jawPos, { r: 0.05, tail: add(add(J.head, mul(headFace, 0.075)), [0, -0.045, 0]), kind: "face" });
B("breast_l", "chest", add(add(J.chest, mul(chestFace, 0.06)), add(mul(nrm(cross(up, chestFace)), 0.055), [0, -0.035, 0])), { r: 0.06, kind: "soft" });
B("breast_r", "chest", add(add(J.chest, mul(chestFace, 0.06)), add(mul(nrm(cross(up, chestFace)), -0.055), [0, -0.035, 0])), { r: 0.06, kind: "soft" });
for (const s of ["l", "r"]) {
  const S = J[`upperarm_${s}`], E = J[`lowerarm_${s}`], W = J[`hand_${s}`], T = J[`handTip_${s}`];
  B(`clavicle_${s}`, "chest", J[`clavicle_${s}`], { r: 0.042 });
  B(`upperarm_${s}`, `clavicle_${s}`, S, { r: 0.055, tail: E });
  B(`upperarm_twist_01_${s}`, `upperarm_${s}`, lerp(S, E, 0.0), { r: 0.065, tail: lerp(S, E, 0.34), kind: "twist" });
  B(`upperarm_twist_02_${s}`, `upperarm_${s}`, lerp(S, E, 0.34), { r: 0.05, tail: lerp(S, E, 0.67), kind: "twist" });
  B(`lowerarm_${s}`, `upperarm_${s}`, E, { r: 0.045, tail: lerp(E, W, 0.34) });
  B(`lowerarm_twist_01_${s}`, `lowerarm_${s}`, lerp(E, W, 0.34), { r: 0.042, tail: lerp(E, W, 0.67), kind: "twist" });
  B(`lowerarm_twist_02_${s}`, `lowerarm_${s}`, lerp(E, W, 0.67), { r: 0.038, tail: W, kind: "twist" });
  B(`hand_${s}`, `lowerarm_${s}`, W, { r: 0.04, tail: lerp(W, T, 0.45) });
  // the fist: knuckles across, fingers curled under toward the palm (three bones each)
  const f = nrm(sub(T, W));
  const across = perp(cross(f, s === "l" ? chestFace : mul(chestFace, -1)), f);
  const palm = nrm(cross(across, f));
  const fingers = ["index", "middle", "ring", "pinky"];
  fingers.forEach((n, k) => {
    const off = (1.5 - k) * 0.019 * (s === "l" ? 1 : -1);
    const k1 = add(lerp(W, T, 0.5), mul(across, off));
    const k2 = add(add(k1, mul(f, 0.03)), mul(palm, 0.008));
    const k3 = add(k2, mul(palm, 0.022));
    B(`${n}_01_${s}`, `hand_${s}`, k1, { r: 0.012, tail: k2, kind: "finger" });
    B(`${n}_02_${s}`, `${n}_01_${s}`, k2, { r: 0.011, tail: k3, kind: "finger" });
    B(`${n}_03_${s}`, `${n}_02_${s}`, k3, { r: 0.01, tail: add(k3, mul(f, -0.018)), kind: "finger" });
  });
  const t1 = add(add(W, mul(f, 0.02)), add(mul(across, 0.03 * (s === "l" ? 1 : -1)), mul(palm, 0.015)));
  const t2 = add(t1, add(mul(f, 0.025), mul(palm, 0.012)));
  const t3 = add(t2, add(mul(f, 0.015), mul(across, -0.015 * (s === "l" ? 1 : -1))));
  B(`thumb_01_${s}`, `hand_${s}`, t1, { r: 0.013, tail: t2, kind: "finger" });
  B(`thumb_02_${s}`, `thumb_01_${s}`, t2, { r: 0.012, tail: t3, kind: "finger" });
  B(`thumb_03_${s}`, `thumb_02_${s}`, t3, { r: 0.011, tail: add(t3, mul(across, -0.02 * (s === "l" ? 1 : -1))), kind: "finger" });
  const H = J[`thigh_${s}`], K = J[`calf_${s}`], A = J[`foot_${s}`], Bl = J[`ball_${s}`], To = J[`toe_${s}`];
  B(`thigh_${s}`, "pelvis", H, { r: 0.085, tail: K });
  B(`thigh_twist_01_${s}`, `thigh_${s}`, H, { r: 0.09, tail: lerp(H, K, 0.5), kind: "twist" });
  B(`calf_${s}`, `thigh_${s}`, K, { r: 0.06, tail: lerp(K, A, 0.5) });
  B(`calf_twist_01_${s}`, `calf_${s}`, lerp(K, A, 0.5), { r: 0.052, tail: A, kind: "twist" });
  B(`foot_${s}`, `calf_${s}`, A, { r: 0.05, tail: Bl });
  B(`ball_${s}`, `foot_${s}`, Bl, { r: 0.04, tail: To });
}

// ── Hair: the ponytail, its dreads in five chains ────────────────────────────
const tie: V = [J.head[0] - 0.005, J.headTop[1] - 0.02, J.head[2] - 0.08];
const ponyPath: V[] = [tie, [-0.18, 1.6, -0.25], [-0.3, 1.5, -0.4], [-0.42, 1.38, -0.5], [-0.5, 1.25, -0.57]];
const hc: V = [J.head[0], J.head[1] + 0.07, J.head[2]];
function segDist(p: V, a: V, b: V): [number, number] {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return [len(sub(p, add(a, mul(ab, t)))), t];
}
function pathDist(p: V, path: V[]): [number, number] { // distance, arc length
  let best = 1e9, s = 0, acc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [d, t] = segDist(p, path[i], path[i + 1]);
    const L = len(sub(path[i + 1], path[i]));
    if (d < best) { best = d; s = acc + t * L; }
    acc += L;
  }
  return [best, s];
}
const isHair = new Uint8Array(NV);
for (let i = 0; i < NV; i++) {
  const p = vp(i);
  if (p[1] < 1.08) continue;
  const dHead = len(sub(p, hc));
  const [dp] = pathDist(p, ponyPath);
  const dArmR = Math.min(segDist(p, J.upperarm_r, J.lowerarm_r)[0] - 0.065, segDist(p, J.lowerarm_r, J.hand_r)[0] - 0.05);
  if (dArmR < 0.01) continue;
  if ((dp < Number(process.env.HAIR_R ?? 0.24) && dHead > 0.105) || (dHead > 0.1 && p[1] > J.headTop[1] - 0.08)) isHair[i] = 1;
}
// five dread chains: hair points grouped by angle round the ponytail's mid axis, joints at the
// mean of each group's points in steps along the path
const ponyAxis = nrm(sub(ponyPath[4], ponyPath[1]));
const ref = perp([0, 1, 0], ponyAxis), ref2 = cross(ponyAxis, ref);
const NCH = 5, NSEG = 5;
let ponyLen = 0;
for (let i = 0; i < ponyPath.length - 1; i++) ponyLen += len(sub(ponyPath[i + 1], ponyPath[i]));
B("hair_root", "head", tie, { r: 0.05, kind: "hair" });
const hairSum = Array.from({ length: NCH }, () => Array.from({ length: NSEG + 1 }, () => [0, 0, 0, 0]));
for (let i = 0; i < NV; i++) {
  if (!isHair[i]) continue;
  const p = vp(i);
  const [, s] = pathDist(p, ponyPath);
  const q = sub(p, tie);
  const ang = Math.atan2(dot(q, ref2), dot(q, ref));
  const ch = Math.min(NCH - 1, Math.floor(((ang + Math.PI) / (2 * Math.PI)) * NCH));
  const seg = Math.min(NSEG, Math.round((s / ponyLen) * NSEG));
  const h = hairSum[ch][seg];
  h[0] += p[0]; h[1] += p[1]; h[2] += p[2]; h[3]++;
}
for (let c = 0; c < NCH; c++) {
  let parent = "hair_root";
  let last: V = tie;
  for (let k = 1; k <= NSEG; k++) {
    const h = hairSum[c][k];
    const ptn: V = h[3] > 4 ? [h[0] / h[3], h[1] / h[3], h[2] / h[3]] : add(last, mul(ponyAxis, ponyLen / NSEG));
    const name = `hair_${c + 1}_${k}`;
    B(name, parent, last, { r: 0.035, tail: ptn, kind: "hair" });
    parent = name;
    last = ptn;
  }
}

// ── Skirt: the free cloth (away from the legs) in eight chains round the hips ─
const isCloth = new Uint8Array(NV);
const clothAxis = J.pelvis;
const legD = (p: V) => Math.min(
  ...["l", "r"].flatMap((s) => [segDist(p, J[`thigh_${s}`], J[`calf_${s}`])[0] - 0.09, segDist(p, J[`calf_${s}`], J[`foot_${s}`])[0] - 0.07]),
);
for (let i = 0; i < NV; i++) {
  const p = vp(i);
  if (p[1] > 0.93 || p[1] < 0.05) continue;
  const armD = Math.min(...["l", "r"].flatMap((s) => [segDist(p, J[`upperarm_${s}`], J[`lowerarm_${s}`])[0] - 0.07, segDist(p, J[`lowerarm_${s}`], J[`hand_${s}`])[0] - 0.06, segDist(p, J[`hand_${s}`], J[`handTip_${s}`])[0] - 0.07]));
  if (armD < 0.02) continue;
  if (legD(p) > 0.025 && len(sub([p[0], 0, p[2]], [clothAxis[0], 0, clothAxis[2]])) > 0.1) isCloth[i] = 1;
}
const NSK = 8, KSK = 4;
const skirt = Array.from({ length: NSK }, () => [] as V[]);
for (let i = 0; i < NV; i++) {
  if (!isCloth[i]) continue;
  const p = vp(i);
  const a = Math.atan2(p[0] - clothAxis[0], p[2] - clothAxis[2]);
  skirt[Math.min(NSK - 1, Math.floor(((a + Math.PI) / (2 * Math.PI)) * NSK))].push(p);
}
const skirtChains: string[][] = [];
skirt.forEach((pts, c) => {
  if (pts.length < 40) return;
  const ys = pts.map((p) => p[1]).sort((a, b) => a - b);
  const lo = ys[Math.floor(ys.length * 0.03)], hi = 0.93;
  const joints: V[] = [];
  for (let k = 0; k <= KSK; k++) {
    const y = hi - ((hi - lo) * k) / KSK;
    const near = pts.filter((p) => Math.abs(p[1] - y) < (hi - lo) / KSK / 1.5);
    const m = near.length ? near.reduce((a, p) => add(a, p), [0, 0, 0] as V) : [0, 0, 0] as V;
    joints.push(near.length ? mul(m, 1 / near.length) : joints[k - 1] ?? [clothAxis[0], y, clothAxis[2]]);
  }
  // the chain's top sits on the belt line, on the side of the hips it hangs from
  const names: string[] = [];
  let parent = "pelvis";
  for (let k = 0; k < KSK; k++) {
    const name = `skirt_${c + 1}_${k + 1}`;
    B(name, parent, joints[k], { r: 0.05, tail: joints[k + 1], kind: "cloth" });
    names.push(name);
    parent = name;
  }
  skirtChains.push(names);
});

// ── Sockets (no skin) ────────────────────────────────────────────────────────
const fist = (s: string) => lerp(J[`hand_${s}`], J[`handTip_${s}`], 0.55);
B("weapon_r", "hand_r", fist("r"), { deform: false, kind: "socket" });
B("weapon_l", "hand_l", fist("l"), { deform: false, kind: "socket" });
B("staff_back", "spine03", add(J.spine03, mul(chestFace, -0.14)), { deform: false, kind: "socket" });
for (const s of ["l", "r"]) {
  B(`ik_foot_${s}`, "root", J[`foot_${s}`], { deform: false, kind: "ik" });
  B(`ik_hand_${s}`, "root", J[`hand_${s}`], { deform: false, kind: "ik" });
}

const BI = Object.fromEntries(bones.map((b, i) => [b.name, i]));
const kids = (n: string) => bones.filter((b) => b.parent === n);
// a bone's segment for skinning: its own tail, else its first deforming child, else a stub
for (const b of bones) {
  if (b.tail) continue;
  const c = kids(b.name).find((k) => k.deform && k.kind === b.kind) ?? kids(b.name).find((k) => k.deform);
  b.tail = c ? c.pos : add(b.pos, [0, 0.03, 0]);
}
console.log(`bones: ${bones.length} (${bones.filter((b) => b.deform).length} deforming); kinds:`, Object.entries(bones.reduce((a, b) => ({ ...a, [b.kind]: (a[b.kind] ?? 0) + 1 }), {} as Record<string, number>)).map(([k, n]) => `${k} ${n}`).join(", "));
console.log(`hair verts ${isHair.reduce((a, b) => a + b, 0)}, cloth verts ${isCloth.reduce((a, b) => a + b, 0)}, skirt chains ${skirtChains.length}`);

// ── Skin weights ─────────────────────────────────────────────────────────────
// each vertex scores every allowed bone by its distance to the bone's segment over the bone's radius;
// soft-min over the nearest, then diffused over the mesh so joints blend, then the best four kept.
const deform = bones.map((b, i) => [b, i] as const).filter(([b]) => b.deform);
const allowed = (i: number, b: Bone): boolean => {
  if (isHair[i]) return b.kind === "hair" || b.name === "head";
  if (b.kind === "hair") return false;
  if (isCloth[i]) return b.kind === "cloth" || b.name === "pelvis";
  if (b.kind === "cloth") return false;
  return true;
};
const W = new Float32Array(NV * bones.length);
for (let i = 0; i < NV; i++) {
  const p = vp(i);
  const sc: [number, number][] = [];
  for (const [b, bi] of deform) {
    if (!allowed(i, b)) continue;
    const [d] = segDist(p, b.pos, b.tail!);
    let score = d / (b.r ?? 0.05);
    if (b.kind === "soft") score *= 1.6; // breasts only near them
    sc.push([score, bi]);
  }
  sc.sort((a, b) => a[0] - b[0]);
  const s0 = sc[0][0];
  for (const [s, bi] of sc.slice(0, 4)) if (s < s0 * 1.25 + 0.05) W[i * bones.length + bi] = Math.exp(-(s - s0) * 6);
}
const NB = bones.length;
const tmp = new Float32Array(NV * NB);
for (let it = 0; it < 6; it++) {
  for (let i = 0; i < NV; i++) {
    const o = i * NB;
    let wsum = 0;
    for (let b = 0; b < NB; b++) tmp[o + b] = W[o + b] * 2;
    wsum = 2;
    for (const n of nbr[i]) { const on = n * NB; for (let b = 0; b < NB; b++) tmp[o + b] += W[on + b]; wsum++; }
    for (let b = 0; b < NB; b++) tmp[o + b] /= wsum;
  }
  W.set(tmp);
}
const skinI = new Uint16Array(NV * 4), skinW = new Float32Array(NV * 4);
for (let i = 0; i < NV; i++) {
  const o = i * NB;
  const top: [number, number][] = [];
  for (let b = 0; b < NB; b++) if (W[o + b] > 1e-4) top.push([W[o + b], b]);
  top.sort((a, b) => b[0] - a[0]);
  const t4 = top.slice(0, 4);
  const s = t4.reduce((a, x) => a + x[0], 0) || 1;
  t4.forEach(([w, b], k) => { skinI[i * 4 + k] = b; skinW[i * 4 + k] = w / s; });
}

// ── The standing rest pose ───────────────────────────────────────────────────
// Every bone's world rotation from its archer frame to its standing frame. Core limb and spine
// directions come from the game's rest skeleton (restPositions(PROPORTIONS.f)); the twist of each
// comes from a second axis (the knee/elbow hinge, the facing of the hips/chest/head, the foot).
const G = restPositions(PROPORTIONS.f) as Record<BoneName, { x: number; y: number; z: number }>;
const g = (n: BoneName): V => [G[n].x, G[n].y, G[n].z];
const gDir = (a: BoneName, b: BoneName): V => nrm(sub(g(b), g(a)));
const MAPDIR: Record<string, [BoneName, BoneName]> = {
  pelvis: ["hips", "spine"], spine01: ["hips", "spine"], spine02: ["spine", "chest"], spine03: ["spine", "chest"], chest: ["chest", "neck"],
  neck01: ["neck", "head"], neck02: ["neck", "head"], head: ["head", "head"],
  clavicle_l: ["clavL", "upperArmL"], clavicle_r: ["clavR", "upperArmR"],
  upperarm_l: ["upperArmL", "foreArmL"], upperarm_r: ["upperArmR", "foreArmR"],
  lowerarm_l: ["foreArmL", "handL"], lowerarm_r: ["foreArmR", "handR"],
  thigh_l: ["thighL", "shinL"], thigh_r: ["thighR", "shinR"], calf_l: ["shinL", "footL"], calf_r: ["shinR", "footR"],
};
const R: Record<string, M3> = {};
const archerFrame: Record<string, M3> = {}, standFrame: Record<string, M3> = {};
const setPair = (n: string, dA: V, sA: V, dT: V, sT: V) => { archerFrame[n] = frame(dA, sA); standFrame[n] = frame(dT, sT); R[n] = mmul(standFrame[n], mT(archerFrame[n])); };
// the torso: up the spine, facing forward
const spineUp = (a: string, b: string): V => nrm(sub(J[b], J[a]));
setPair("pelvis", spineUp("pelvis", "spine01"), pelvisFace, [0, 1, 0], [0, 0, 1]);
setPair("spine01", spineUp("spine01", "spine02"), lerp(pelvisFace, chestFace, 0.25), [0, 1, 0], [0, 0, 1]);
setPair("spine02", spineUp("spine02", "spine03"), lerp(pelvisFace, chestFace, 0.5), [0, 1, 0], [0, 0, 1]);
setPair("spine03", spineUp("spine03", "chest"), lerp(pelvisFace, chestFace, 0.75), [0, 1, 0], [0, 0, 1]);
setPair("chest", spineUp("chest", "neck01"), chestFace, nrm([0, 1, 0.08]), [0, 0, 1]);
setPair("neck01", spineUp("neck01", "neck02"), lerp(chestFace, headFace, 0.4), nrm([0, 1, 0.12]), [0, 0, 1]);
setPair("neck02", spineUp("neck02", "head"), lerp(chestFace, headFace, 0.7), nrm([0, 1, 0.05]), [0, 0, 1]);
setPair("head", spineUp("head", "headTop"), headFace, nrm([0, 1, -Number(process.env.HEAD_TILT ?? 0.42)]), [0, 0, 1]);
for (const s of ["l", "r"]) {
  const L = s === "l" ? "L" : "R";
  const S = J[`upperarm_${s}`], E = J[`lowerarm_${s}`], Wr = J[`hand_${s}`], T = J[`handTip_${s}`];
  // the elbow hinge (archer) → the standing hinge: arms hang with the elbow's bend forward
  const hingeA = nrm(cross(sub(E, S), sub(Wr, E)));
  const uT = gDir(`upperArm${L}` as BoneName, `foreArm${L}` as BoneName), fT = gDir(`foreArm${L}` as BoneName, `hand${L}` as BoneName);
  const hingeT: V = s === "l" ? [-1, 0, 0] : [-1, 0, 0];
  setPair(`clavicle_${s}`, nrm(sub(S, J[`clavicle_${s}`])), chestFace, gDir(`clav${L}` as BoneName, `upperArm${L}` as BoneName), [0, 0, 1]);
  setPair(`upperarm_${s}`, nrm(sub(E, S)), hingeA, uT, hingeT);
  setPair(`lowerarm_${s}`, nrm(sub(Wr, E)), hingeA, fT, hingeT);
  // the fist: knuckles forward, the thumb's side up the front
  const fA = nrm(sub(T, Wr));
  setPair(`hand_${s}`, fA, hingeA, fT, hingeT);
  const H = J[`thigh_${s}`], K = J[`calf_${s}`], A = J[`foot_${s}`], Bl = J[`ball_${s}`];
  const kneeA = nrm(cross(sub(K, H), sub(A, K)));
  const kneeHinge = len(kneeA) > 0.2 ? kneeA : [1, 0, 0] as V;
  setPair(`thigh_${s}`, nrm(sub(K, H)), kneeHinge, gDir(`thigh${L}` as BoneName, `shin${L}` as BoneName), [1, 0, 0]);
  setPair(`calf_${s}`, nrm(sub(A, K)), kneeHinge, gDir(`shin${L}` as BoneName, `foot${L}` as BoneName), [1, 0, 0]);
  const footFwd = perp(sub(Bl, A), [0, 1, 0]);
  setPair(`foot_${s}`, nrm(sub(Bl, A)), [0, 1, 0], nrm([0, -0.35, 1]), [0, 1, 0]);
  void footFwd;
  setPair(`ball_${s}`, nrm(sub(J[`toe_${s}`], Bl)), [0, 1, 0], [0, 0, 1], [0, 1, 0]);
}
// everything else inherits its parent's rotation; hair and cloth then swing to hang under gravity
for (const b of bones) if (!R[b.name]) R[b.name] = b.parent ? R[b.parent] : I3;
// the knee/elbow hinge sign: if a limb's rest bends backward, flip its hinge target
// (cheap check: in the standing frame the forearm must not point behind the upper arm)

// new joint positions by FK (lengths kept): child = parent' + R_parent (child - parent)
const NP: Record<string, V> = {};
for (const b of bones) {
  if (!b.parent) { NP[b.name] = b.pos; continue; }
  const pa = bones[BI[b.parent]];
  NP[b.name] = add(NP[pa.name], mv(R[pa.name], sub(b.pos, pa.pos)));
}
// hair & cloth: each chain bone turned so its segment hangs down (blend), FK down the chain
const hang = (b: Bone, gravity: number) => {
  const dA = nrm(sub(b.tail!, b.pos));
  const dP = mv(R[b.parent!], dA);
  const want = nrm(lerp(dP, [0, -1, 0], gravity));
  R[b.name] = mmul(rotBetween(dP, want), R[b.parent!]);
};
for (const b of bones) if (b.kind === "hair" && b.name !== "hair_root") hang(b, Number(process.env.HAIR_G ?? 0.85));
for (const b of bones) if (b.kind === "cloth") hang(b, Number(process.env.CLOTH_G ?? 0.45));
for (const b of bones) {
  if (!b.parent) continue;
  const pa = bones[BI[b.parent]];
  NP[b.name] = add(NP[pa.name], mv(R[pa.name], sub(b.pos, pa.pos)));
}
// stand her on the ground, centred
let minY = 1e9;
const posed = new Float32Array(NV * 3);
// dual-quaternion-style blend (rotation matrices averaged then re-orthonormalised would collapse;
// use the per-vertex blend of the bones' transformed positions, LBS, then correct volume by
// blending rotations with the dominant bone's quaternion where weights are split)
const quat = (m: M3): [number, number, number, number] => {
  const tr = m[0] + m[4] + m[8];
  let w, x, y, z;
  if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; w = 0.25 * S; x = (m[7] - m[5]) / S; y = (m[2] - m[6]) / S; z = (m[3] - m[1]) / S; }
  else if (m[0] > m[4] && m[0] > m[8]) { const S = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; w = (m[7] - m[5]) / S; x = 0.25 * S; y = (m[1] + m[3]) / S; z = (m[2] + m[6]) / S; }
  else if (m[4] > m[8]) { const S = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; w = (m[2] - m[6]) / S; x = (m[1] + m[3]) / S; y = 0.25 * S; z = (m[5] + m[7]) / S; }
  else { const S = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; w = (m[3] - m[1]) / S; x = (m[2] + m[6]) / S; y = (m[5] + m[7]) / S; z = 0.25 * S; }
  return [x, y, z, w];
};
const qmat = ([x, y, z, w]: number[]): M3 => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
const Q = bones.map((b) => quat(R[b.name]));
// dual quaternion skinning: real part q, dual part 0.5 * t * q with t the bone's translation
const qmul = (a: number[], b: number[]) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const DQ = bones.map((b, i) => {
  const q = Q[i];
  const t = sub(NP[b.name], mv(R[b.name], b.pos)); // x' = R x + t
  const d = qmul([t[0], t[1], t[2], 0], q).map((v) => v * 0.5);
  return [q, d];
});
for (let i = 0; i < NV; i++) {
  const r = [0, 0, 0, 0], d = [0, 0, 0, 0];
  const q0 = DQ[skinI[i * 4]][0];
  for (let k = 0; k < 4; k++) {
    const w = skinW[i * 4 + k];
    if (!w) continue;
    const [q, dd] = DQ[skinI[i * 4 + k]];
    const s = q[0] * q0[0] + q[1] * q0[1] + q[2] * q0[2] + q[3] * q0[3] < 0 ? -w : w;
    for (let c = 0; c < 4; c++) { r[c] += q[c] * s; d[c] += dd[c] * s; }
  }
  const l = Math.hypot(...r);
  for (let c = 0; c < 4; c++) { r[c] /= l; d[c] /= l; }
  const M = qmat(r);
  // translation = 2 * d * conj(r)
  const t = qmul(d, [-r[0], -r[1], -r[2], r[3]]).map((v) => v * 2);
  const v = mv(M, vp(i));
  posed[i * 3] = v[0] + t[0]; posed[i * 3 + 1] = v[1] + t[1]; posed[i * 3 + 2] = v[2] + t[2];
  minY = Math.min(minY, posed[i * 3 + 1]);
}
// centre on the hips over the feet, feet on the ground
const cx = NP.pelvis[0], cz = NP.pelvis[2];
for (let i = 0; i < NV; i++) { posed[i * 3] -= cx; posed[i * 3 + 1] -= minY; posed[i * 3 + 2] -= cz; }
for (const b of bones) NP[b.name] = [NP[b.name][0] - cx, NP[b.name][1] - minY, NP[b.name][2] - cz];
NP.root = [0, 0, 0];
// scale to the game's size: her hips at the game operator's hip height
const SCALE = (G.hips.y + 0.02) / NP.pelvis[1];
for (let i = 0; i < NV * 3; i++) posed[i] *= SCALE;
for (const b of bones) NP[b.name] = mul(NP[b.name], SCALE);
console.log(`scale ${SCALE.toFixed(3)}`);
for (const s of ["l", "r"]) { NP[`ik_foot_${s}`] = NP[`foot_${s}`]; NP[`ik_hand_${s}`] = NP[`hand_${s}`]; }

if (process.env.DEBUG) {
  const ang = (m: M3) => (Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2))) * 180) / Math.PI;
  for (const b of bones) if (["core", "twist"].includes(b.kind) || b.name.startsWith("skirt_") && b.name.endsWith("_1")) console.log(b.name.padEnd(22), "rot", ang(R[b.name]).toFixed(0).padStart(4), "°  archer", b.pos.map((x) => x.toFixed(2)).join(","), " → rest", NP[b.name].map((x) => x.toFixed(2)).join(","));
}
if (process.env.PROBE) {
  const c = JSON.parse(process.env.PROBE) as V;
  let n = 0;
  for (let i = 0; i < NV && n < 8; i++) {
    if (len(sub(vp(i), c)) > 0.03) continue;
    n++;
    const ws = [0, 1, 2, 3].map((k) => `${bones[skinI[i * 4 + k]].name}:${skinW[i * 4 + k].toFixed(2)}`).join(" ");
    console.log(vp(i).map((x) => x.toFixed(3)).join(","), "→", [posed[i * 3], posed[i * 3 + 1], posed[i * 3 + 2]].map((x) => x.toFixed(3)).join(","), ws);
  }
}
// ── Paint: a material per vertex, from the archer-pose geometry and the skin weights ──────────
// 0 skin · 1 dreadlocks · 2 crop top & scarf · 3 skirt · 4 leather wraps · 5 fur cuffs · 6 boot leather
// 7 belt & props (wood, dark leather) · 8 face (skin, with the paint in the shader)
const MAT = new Uint8Array(NV);
const dom = (i: number) => bones[skinI[i * 4]];
const domIs = (i: number, ...names: string[]) => names.some((n) => dom(i).name.startsWith(n));
for (let i = 0; i < NV; i++) {
  const p = vp(i);
  const b = dom(i);
  let m = 0;
  if (isHair[i] || b.kind === "hair") m = 1;
  else if (isCloth[i] || b.kind === "cloth") m = 3;
  else if (domIs(i, "head", "jaw")) {
    // the face: the front of the head below the hairline; the rest of the scalp is braided
    const q = nrm(sub(p, hc));
    const front = dot(q, headFace);
    m = (front > 0.35 && p[1] < hc[1] + 0.085) || p[1] < hc[1] - 0.03 ? 8 : 1;
  }
  else if (domIs(i, "neck")) m = segDist(p, J.neck01, J.head)[0] > 0.062 ? 2 : 0;
  else if (domIs(i, "chest", "breast", "spine03", "clavicle")) m = 2;
  else if (domIs(i, "spine02", "spine01")) m = p[1] > 1.0 && p[1] < 1.045 ? 0 : p[1] >= 1.045 ? 2 : 7;
  else if (domIs(i, "pelvis")) m = 7;
  else if (domIs(i, "upperarm")) m = 0;
  else if (domIs(i, "lowerarm")) m = 4;
  else if (domIs(i, "hand", "index", "middle", "ring", "pinky", "thumb")) m = 0;
  else if (domIs(i, "thigh")) m = 0;
  else if (domIs(i, "calf")) {
    // the fur cuff: the boot's rolled top, a band above the ankle
    const s = b.name.endsWith("_l") ? "l" : "r";
    const t = segDist(p, J[`calf_${s}`], J[`foot_${s}`])[1];
    m = t > 0.62 && t < 0.86 ? 5 : 4;
  } else if (domIs(i, "foot", "ball")) m = 6;
  MAT[i] = m;
}
// the belt line: a band round the waist in the archer pose, whatever bone it follows
for (let i = 0; i < NV; i++) {
  const p = vp(i);
  if (MAT[i] !== 1 && p[1] > 0.93 && p[1] < 1.0 && len(sub([p[0], 0, p[2]], [J.spine01[0], 0, J.spine01[2]])) < 0.2) MAT[i] = 7;
}
const matCount = Array.from({ length: 9 }, (_, m) => MAT.reduce((a, x) => a + (x === m ? 1 : 0), 0));
console.log("paint:", ["skin", "hair", "top", "skirt", "wraps", "fur", "boots", "belt", "face"].map((n, m) => `${n} ${matCount[m]}`).join(", "));
const out = {
  lod: LOD,
  mat: Buffer.from(MAT.buffer).toString("base64"),
  head: NP.head, 
  bones: bones.map((b) => ({ name: b.name, parent: b.parent, kind: b.kind, deform: b.deform, rest: NP[b.name].map((x) => +x.toFixed(5)), archer: b.pos.map((x) => +x.toFixed(5)) })),
  pos: Buffer.from(posed.buffer).toString("base64"),
  archerPos: MJ.pos,
  idx: MJ.idx,
  skinIndex: Buffer.from(skinI.buffer).toString("base64"),
  skinWeight: Buffer.from(skinW.buffer).toString("base64"),
  hair: Buffer.from(isHair.buffer).toString("base64"),
  cloth: Buffer.from(isCloth.buffer).toString("base64"),
};
writeFileSync(`dev/operator/out/archer-rig-${LOD}.json`, JSON.stringify(out));
console.log(`rest height ${(Math.max(...Array.from({ length: NV }, (_, i) => posed[i * 3 + 1]))).toFixed(3)} m → dev/operator/out/archer-rig-${LOD}.json`);
