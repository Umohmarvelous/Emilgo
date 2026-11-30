// The archer's rig (dev only; not the game's skeleton). From the fitted joints (rigfit.ts) it builds
// a full character skeleton — core, twist bones, fingers, breasts, jaw, a dreadlock ponytail and the
// skirt as physics-style chains, weapon and IK sockets — skins the sculpt to it, then poses her out
// of the archer stance into a standing rest pose that matches the game's (arms hanging, palms in,
// facing +z), so the game's motion-captured clips drive her core bones directly.
// The bones and weights are worked out on the 120k lobby mesh, then carried over to the mesh being
// rigged (closest point on the lobby surface), so every detail level shares one skin.
//   tsx tools/operator/rig.ts [full|hero|lod0|lod1]  → dev/operator/out/archer-rig-<lod>.json
import { readFileSync, writeFileSync } from "node:fs";
import { PROPORTIONS, restPositions, type BoneName } from "../../src/world/human/skeleton";
import { GUESS, type V } from "./rigfit";
import { loadLod, thickness, wrapBind, wrapApply, bvhOf, vertexNormals } from "./mesh";
import { DoubleSide, Ray, Vector3 } from "three";
import { drape } from "./drape";
import { fillHole } from "./fill";
import { underbody } from "./under";
import { writeRig } from "./rigpack";

const LOD = process.argv[2] ?? "full";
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

/** A binary min-heap of (key, value) pairs. */
class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k, v = this.v, top: [number, number] = [k[0], v[0]], lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = lk;
        if (l < k.length && k[l] < mk) { m = l; mk = k[l]; }
        if (r < k.length && k[r] < mk) { m = r; mk = k[r]; }
        if (m === i) break;
        k[i] = k[m]; v[i] = v[m]; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

// ── The mesh ─────────────────────────────────────────────────────────────────
const MJ = JSON.parse(readFileSync("dev/operator/out/archer-hero.json", "utf8"));
let P = new Float32Array(Uint8Array.from(Buffer.from(MJ.pos, "base64")).buffer);
let IDX = new Uint32Array(Uint8Array.from(Buffer.from(MJ.idx, "base64")).buffer);
let NV = P.length / 3;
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

// ── The sculpt's parts (tools/operator/seg.ts on the full mesh), carried to this mesh ──────────
const SEG = JSON.parse(readFileSync("dev/operator/out/archer-seg-lab.json", "utf8")) as { labels: string[]; lab: string };
const L = Object.fromEntries(SEG.labels.map((n, i) => [n, i])) as Record<string, number>;
const FULL = await loadLod("full");
const FULL_LAB = Uint8Array.from(Buffer.from(SEG.lab, "base64"));
let LAB = new Uint8Array(NV);
{
  const bvh = bvhOf(FULL.P, FULL.I), hit = { point: new Vector3(), distance: 0, faceIndex: 0 }, v = new Vector3();
  for (let i = 0; i < NV; i++) {
    v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    bvh.closestPointToPoint(v, hit as never);
    const f = hit.faceIndex;
    let best = FULL.I[f * 3], bd = 1e9;
    for (let k = 0; k < 3; k++) { const c = FULL.I[f * 3 + k], d = Math.hypot(FULL.P[c * 3] - hit.point.x, FULL.P[c * 3 + 1] - hit.point.y, FULL.P[c * 3 + 2] - hit.point.z); if (d < bd) { bd = d; best = c; } }
    LAB[i] = FULL_LAB[best];
  }
}
// what moves free: the dreads (not the cornrows on her scalp) and, below the belt, the skirt, the
// sash's tails and the bead strands
const hangs = (lab: number, p: V) =>
  lab === L.hair ? len(sub(p, [J.head[0], J.head[1] + 0.07, J.head[2]])) > 0.15
  : (lab === L.skirt || lab === L.sash || lab === L.beads) && p[1] < Number(process.env.BELT_Y ?? 0.86);

// ── How thick the sculpt is at each vertex (a ray straight in, to the far side) ────────────────
// Dreads, beads, tassels and skirt flaps are thin; limbs and torso are thick. The hair and cloth
// regions grow from sure seeds along thin geometry only, so a dread lying on the shoulder or a bead
// strand hanging by the thigh is still hair or cloth, and the growth stops where it meets a limb.
const THICK = thickness(P, IDX);
function grow(region: Uint8Array, ok: (i: number) => boolean): number {
  const queue: number[] = [];
  for (let i = 0; i < NV; i++) if (region[i]) queue.push(i);
  let added = 0;
  for (let h = 0; h < queue.length; h++) for (const j of nbr[queue[h]]) {
    if (region[j] || !ok(j)) continue;
    region[j] = 1;
    added++;
    queue.push(j);
  }
  return added;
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
let isHair = new Uint8Array(NV);
for (let i = 0; i < NV; i++) if (LAB[i] === L.hair && hangs(LAB[i], vp(i))) isHair[i] = 1;
const hairGrown = 0;
// five dread chains: hair points grouped by angle round the ponytail's mid axis, joints at the
// mean of each group's points in steps along the path
const ponyAxis = nrm(sub(ponyPath[4], ponyPath[1]));
const ref = perp([0, 1, 0], ponyAxis), ref2 = cross(ponyAxis, ref);
const NCH = 5, NSEG = 5;
let ponyLen = 0;
for (let i = 0; i < ponyPath.length - 1; i++) ponyLen += len(sub(ponyPath[i + 1], ponyPath[i]));
B("hair_root", "head", tie, { r: 0.05, kind: "hair" });
// how far along the hair each hair vertex is from where it leaves the scalp, walking over the hair
// only (Dijkstra): a dread's tip is far along it wherever it happens to lie, even on her shoulder
const hairS = new Float32Array(NV).fill(Infinity);
{
  const heap: [number, number][] = [];
  const push = (d: number, i: number) => {
    heap.push([d, i]);
    for (let k = heap.length - 1; k > 0;) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
  };
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
      }
    }
    return top;
  };
  for (let i = 0; i < NV; i++) if (isHair[i] && nbr[i].some((j) => !isHair[j] && len(sub(vp(j), hc)) < 0.16)) { hairS[i] = 0; push(0, i); }
  while (heap.length) {
    const [d, i] = pop();
    if (d > hairS[i]) continue;
    for (const j of nbr[i]) {
      if (!isHair[j]) continue;
      const nd = d + len(sub(vp(i), vp(j)));
      if (nd < hairS[j]) { hairS[j] = nd; push(nd, j); }
    }
  }
  // hair not joined to the scalp (a loose piece): its distance along the ponytail's path
  for (let i = 0; i < NV; i++) if (isHair[i] && !Number.isFinite(hairS[i])) hairS[i] = pathDist(vp(i), ponyPath)[1];
}
const hairSorted = Array.from(hairS.filter((x, i) => isHair[i])).sort((a, b) => a - b);
const hairLen = hairSorted[Math.floor(hairSorted.length * 0.97)];
console.log(`hair: ${(hairLen * 100).toFixed(0)} cm from the scalp to the dread tips (97th percentile)`);
const hairSum = Array.from({ length: NCH }, () => Array.from({ length: NSEG + 1 }, () => [0, 0, 0, 0]));
for (let i = 0; i < NV; i++) {
  if (!isHair[i]) continue;
  const p = vp(i);
  const s = (hairS[i] / hairLen) * ponyLen;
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
let isCloth = new Uint8Array(NV);
const clothAxis = J.pelvis;
const legD = (p: V) => Math.min(
  ...["l", "r"].flatMap((s) => [segDist(p, J[`thigh_${s}`], J[`calf_${s}`])[0] - 0.09, segDist(p, J[`calf_${s}`], J[`foot_${s}`])[0] - 0.07]),
);
for (let i = 0; i < NV; i++) if (LAB[i] !== L.hair && hangs(LAB[i], vp(i))) isCloth[i] = 1;
const clothGrown = 0;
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
console.log(`hair verts ${isHair.reduce((a, b) => a + b, 0)} (${hairGrown} grown along thin dreads), cloth verts ${isCloth.reduce((a, b) => a + b, 0)} (${clothGrown} grown), skirt chains ${skirtChains.length}`);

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
// A bone only takes skin it can "see" from inside the body: the straight line from just under the
// skin to the nearest point on the bone must not leave the surface. Where the sculpt's parts touch
// (the drawing fist on the scarf, the lunge thigh against the skirt), the other part's bone is
// nearer but behind two walls of surface, so the skin stays with its own limb.
const NRM = vertexNormals(P, IDX), BVH0 = bvhOf(P, IDX);
const top0 = new Int32Array(NV).fill(-1);
{
  const ray = new Ray(), o = new Vector3(), q = new Vector3();
  const sees = (i: number, b: Bone): boolean => {
    const p = vp(i), ab = sub(b.tail!, b.pos), t = Math.max(0, Math.min(1, dot(sub(p, b.pos), ab) / dot(ab, ab)));
    o.set(p[0] - NRM[i * 3] * 0.0012, p[1] - NRM[i * 3 + 1] * 0.0012, p[2] - NRM[i * 3 + 2] * 0.0012);
    q.set(b.pos[0] + ab[0] * t, b.pos[1] + ab[1] * t, b.pos[2] + ab[2] * t);
    const d = o.distanceTo(q);
    if (d < 0.003) return true;
    ray.origin.copy(o); ray.direction.copy(q).sub(o).normalize();
    return !BVH0.raycastFirst(ray, DoubleSide, 0, d - 0.002);
  };
  let blind = 0;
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
    // body skin: bones it cannot see from inside go to the back of the queue (if any bone near is seen)
    if (!isHair[i] && !isCloth[i] && process.env.SEE !== "0") {
      const near = sc.slice(0, 6), seen = near.filter(([, bi]) => sees(i, bones[bi]));
      if (seen.length && seen[0] !== near[0]) {
        blind++;
        const rest = sc.filter((x) => !seen.includes(x));
        sc.splice(0, sc.length, ...seen, ...rest.map(([s, bi]) => [s + 4, bi] as [number, number]));
      }
    }
    const s0 = sc[0][0];
    top0[i] = sc[0][1];
    for (const [s, bi] of sc.slice(0, 4)) if (s < s0 * 1.25 + 0.05) W[i * bones.length + bi] = Math.exp(-(s - s0) * 6);
  }
  console.log(`skin by sight: ${blind} vertices passed over a nearer bone they could not see`);
}
const NB = bones.length;
// Where two parts of the sculpt only touch, nothing should flow between them (weights, smoothing):
// each vertex's limb and place along it (from its first bone), and the pairs that are really joined.
const limbOf = (bi: number): [string, number] => {
  const b = bones[bi], n = b.name.replace(/_twist_0\d/, ""), s = n.slice(-2);
  if (b.kind === "hair") return ["hair", 0];
  if (b.kind === "cloth") return ["cloth", 0];
  if (/^upperarm/.test(n)) return [`arm${s}`, 1];
  if (/^lowerarm/.test(n)) return [`arm${s}`, 2];
  if (/^(hand|index|middle|ring|pinky|thumb)/.test(n)) return [`arm${s}`, 3];
  if (/^thigh/.test(n)) return [`leg${s}`, 1];
  if (/^calf/.test(n)) return [`leg${s}`, 2];
  if (/^(foot|ball)/.test(n)) return [`leg${s}`, 3];
  const T: Record<string, number> = { pelvis: 0, spine01: 1, spine02: 2, spine03: 3, chest: 4, breast_l: 4, breast_r: 4, clavicle_l: 4, clavicle_r: 4, neck01: 5, neck02: 5, head: 6, jaw: 6 };
  return ["torso", T[n] ?? 3];
};
const LIMB = Array.from({ length: NV }, (_, i) => (isHair[i] ? (["hair", 0] as [string, number]) : isCloth[i] ? (["cloth", 0] as [string, number]) : limbOf(top0[i])));
const joined = (i: number, j: number): boolean => {
  const [a, x] = LIMB[i], [b, y] = LIMB[j];
  if (a === b) return Math.abs(x - y) <= (a === "torso" ? 2 : 1);
  const pair = (u: string, w: string) => (a === u && b === w) || (a === w && b === u);
  const tv = a === "torso" ? x : y, ov = a === "torso" ? y : x;
  if (pair("torso", "hair")) return tv === 6 && hairS[isHair[i] ? i : j] < 0.04;
  if (pair("torso", "cloth")) return tv <= 2;
  if (a === "torso" && b.startsWith("arm") || b === "torso" && a.startsWith("arm")) return ov === 1 && tv >= 3;
  if (a === "torso" && b.startsWith("leg") || b === "torso" && a.startsWith("leg")) return ov === 1 && tv <= 1;
  return false;
};
const link: number[][] = nbr.map((ns, i) => ns.filter((j) => joined(i, j)));
{
  let cut = 0;
  for (let i = 0; i < NV; i++) cut += nbr[i].length - link[i].length;
  console.log(`contacts: ${cut / 2} edges between parts that only touch (no weights or smoothing across them)`);
}
// hair: by how far along the hair, not by distance — the link over that stretch, blending into the
// next at its ends; the first 3 cm on the head. The chain (round the ponytail) by the nearest one.
for (let i = 0; i < NV; i++) {
  if (!isHair[i]) continue;
  const o = i * NB;
  // each chain's share: by how near its links pass (soft, 4 cm), so chains blend where they meet
  const share: number[] = [];
  for (let c = 1; c <= NCH; c++) {
    let best = 1e9;
    for (let k = 1; k <= NSEG; k++) { const b = bones[BI[`hair_${c}_${k}`]]; best = Math.min(best, segDist(vp(i), b.pos, b.tail!)[0]); }
    share.push(Math.exp(-((best / 0.04) ** 2)));
  }
  const top2 = share.map((x, c) => [x, c]).sort((a, b) => b[0] - a[0]).slice(0, 2);
  const ssum = top2.reduce((a, x) => a + x[0], 0) || 1;
  for (let b = 0; b < NB; b++) W[o + b] = 0;
  const u = Math.min(1, hairS[i] / hairLen) * NSEG, root = Math.max(0, 1 - hairS[i] / 0.03);
  for (const [sh, c] of top2) for (let k = 1; k <= NSEG; k++) {
    const t = k === NSEG && u > NSEG - 0.5 ? 1 : Math.max(0, 1 - Math.abs(u - (k - 0.5)));
    W[o + BI[`hair_${c + 1}_${k}`]] += t * (1 - root) * (sh / ssum);
  }
  W[o + BI.head] = root;
}
const tmp = new Float32Array(NV * NB);
for (let it = 0; it < 6; it++) {
  for (let i = 0; i < NV; i++) {
    const o = i * NB;
    let wsum = 0;
    for (let b = 0; b < NB; b++) tmp[o + b] = W[o + b] * 2;
    wsum = 2;
    for (const n of link[i]) { const on = n * NB; for (let b = 0; b < NB; b++) tmp[o + b] += W[on + b]; wsum++; }
    for (let b = 0; b < NB; b++) tmp[o + b] /= wsum;
  }
  W.set(tmp);
}
// The dagger at her back and the sheath on her hip are rigid, carried by the pelvis.
for (let i = 0; i < NV; i++) if (LAB[i] === L.blade || LAB[i] === L.sheath) { const o = i * NB; for (let b = 0; b < NB; b++) W[o + b] = 0; W[o + BI.pelvis] = 1; }
// Elbows and knees: a folded limb's two halves touch (the drawing arm's forearm lies against its
// biceps), so distance alone hands one half's skin to the other's bone, which tears when the limb
// straightens. Near each of these joints the split is the plane through the hinge that bisects the
// two bones: one side to the upper bone (and its twists), the other to the lower, 1.5 cm blend.
{
  const JOINTS: [string, string, string, string[], string[]][] = ["l", "r"].flatMap((s) => [
    [`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, [`upperarm_${s}`, `upperarm_twist_01_${s}`, `upperarm_twist_02_${s}`], [`lowerarm_${s}`, `lowerarm_twist_01_${s}`, `lowerarm_twist_02_${s}`]],
    [`thigh_${s}`, `calf_${s}`, `foot_${s}`, [`thigh_${s}`, `thigh_twist_01_${s}`], [`calf_${s}`, `calf_twist_01_${s}`]],
  ] as [string, string, string, string[], string[]][]);
  let moved = 0;
  for (const [a, m, z, upN, loN] of JOINTS) {
    const A = J[a], E = J[m], Z = J[z];
    const toA = nrm(sub(A, E)), toZ = nrm(sub(Z, E));
    const sep = nrm(sub(toZ, toA)); // positive on the lower bone's side
    const reach = 0.6 * Math.min(len(sub(A, E)), len(sub(Z, E)));
    const up = upN.map((n) => BI[n]), lo = loN.map((n) => BI[n]), fam = new Set([...up, ...lo]);
    for (let i = 0; i < NV; i++) {
      if (isHair[i] || isCloth[i]) continue;
      const p = vp(i);
      if (len(sub(p, E)) > reach) continue;
      const o = i * NB;
      let famW = 0, upW = 0, loW = 0;
      for (const b of fam) famW += W[o + b];
      let tot = 0;
      for (let b = 0; b < NB; b++) tot += W[o + b];
      if (famW < 0.5 * tot) continue; // not this limb's skin
      for (const b of up) upW += W[o + b];
      for (const b of lo) loW += W[o + b];
      const t = Math.min(1, Math.max(0, (dot(sub(p, E), sep) + 0.015) / 0.03)), lf = t * t * (3 - 2 * t);
      // the new split, each side shared among its bones as before (or all on the main bone)
      for (const b of up) W[o + b] = upW > 1e-6 ? (W[o + b] / upW) * famW * (1 - lf) : b === up[0] ? famW * (1 - lf) : 0;
      for (const b of lo) W[o + b] = loW > 1e-6 ? (W[o + b] / loW) * famW * lf : b === lo[0] ? famW * lf : 0;
      moved++;
    }
  }
  console.log(`elbows and knees split at their bisecting planes: ${moved} vertices`);
}
// The head is one rigid piece above a cut along the jaw line: from the nape, 3.5 cm under the head
// joint, down to under the chin (in the head's own forward direction), blending into the neck over
// the next 2 cm below it. The jaw keeps no skin (the sculpt's mouth is closed).
{
  const hb = BI.head, jb = BI.jaw;
  for (let i = 0; i < NV; i++) {
    const p = vp(i);
    if (isHair[i] || len(sub(p, hc)) > 0.2) continue;
    const q = sub(p, J.head), f = dot(q, headFace), v = q[1];
    const cut = -0.035 - 0.54 * (f + 0.07);
    const h = Math.min(1, Math.max(0, (v - (cut - 0.02)) / 0.03));
    const o = i * NB;
    const hs = h * h * (3 - 2 * h);
    W[o + hb] += W[o + jb];
    W[o + jb] = 0;
    for (let b = 0; b < NB; b++) W[o + b] *= 1 - hs;
    W[o + hb] += hs;
  }
}
// Cloth near a thigh follows it in part (as game skirts do), so a flap lying on the thigh moves
// with it instead of letting the leg through: up to 70% at the thigh, none 7 cm away, and only
// above the knee (below it a flap would swing round with the shin).
{
  const legBones = ["thigh_l", "thigh_r"];
  for (let i = 0; i < NV; i++) {
    if (!isCloth[i]) continue;
    const p = vp(i);
    let best = 1e9, lb = "";
    for (const n of legBones) {
      const s = n.endsWith("_l") ? "l" : "r", r = n.startsWith("thigh") ? 0.09 : 0.07;
      const d = n.startsWith("thigh") ? segDist(p, J[`thigh_${s}`], J[`calf_${s}`])[0] - r : segDist(p, J[`calf_${s}`], J[`foot_${s}`])[0] - r;
      if (d < best) { best = d; lb = n; }
    }
    const s = lb.endsWith("_l") ? "l" : "r", knee = segDist(p, J[`thigh_${s}`], J[`calf_${s}`])[1];
    const inf = 0.7 * Math.min(1, Math.max(0, 1 - best / Number(process.env.LEG_REACH ?? 0.07))) * Math.min(1, Math.max(0, (0.92 - knee) / 0.2));
    if (inf <= 0) continue;
    const o = i * NB;
    for (let b = 0; b < NB; b++) W[o + b] *= 1 - inf;
    W[o + BI[lb]] += inf;
  }
}
let skinI = new Uint16Array(NV * 4), skinW = new Float32Array(NV * 4);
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
const hairLevelR: M3[] = [];
// hair & cloth: each chain bone turned so its segment hangs down (blend), FK down the chain
const hang = (b: Bone, gravity: number) => {
  const dA = nrm(sub(b.tail!, b.pos));
  const dP = mv(R[b.parent!], dA);
  const want = nrm(lerp(dP, [0, -1, 0], gravity));
  R[b.name] = mmul(rotBetween(dP, want), R[b.parent!]);
};
{
  // every chain's k-th link takes the same turn (from the ponytail path's k-th stretch), so the
  // dreads keep their places among each other and the bundle bends smoothly from the crown down
  const G = Number(process.env.HAIR_G ?? 0.6);
  const at = (sArc: number): V => { // direction of the ponytail path at arc length s
    let acc = 0;
    for (let i = 0; i < ponyPath.length - 1; i++) {
      const L = len(sub(ponyPath[i + 1], ponyPath[i]));
      if (sArc <= acc + L || i === ponyPath.length - 2) return nrm(sub(ponyPath[i + 1], ponyPath[i]));
      acc += L;
    }
    return [0, -1, 0];
  };
  let Rl = R.hair_root ?? R.head;
  hairLevelR.length = 0;
  hairLevelR.push(Rl);
  for (let k = 1; k <= NSEG; k++) {
    const dA = at(((k - 0.5) / NSEG) * ponyLen), dP = mv(Rl, dA);
    const g = G * [0, 0.25, 0.55, 0.8, 1, 1, 1][Math.min(6, k)];
    Rl = mmul(rotBetween(dP, nrm(lerp(dP, [0, -1, 0], g))), Rl);
    for (let c = 1; c <= NCH; c++) R[`hair_${c}_${k}`] = Rl;
    hairLevelR.push(Rl);
  }
}
for (const b of bones) if (b.kind === "cloth") hang(b, Number(process.env.CLOTH_G ?? 0));
for (const b of bones) {
  if (!b.parent) continue;
  const pa = bones[BI[b.parent]];
  NP[b.name] = add(NP[pa.name], mv(R[pa.name], sub(b.pos, pa.pos)));
}
// stand her on the ground, centred
let minY = 1e9;
let posed = new Float32Array(NV * 3);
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
// ── The standing shape of the hair and cloth (their weights are for moving from it) ────────────
// Hair: one smooth bend of the whole ponytail — joints along its path at equal arc lengths, each
// stretch turned by its level's rotation, every hair vertex blended by how far along the hair it is
// (so neighbouring dreads, fused or not, move together and nothing tears); the first 3 cm with the
// head. Cloth: hangs from the pelvis as sculpted, blending into the body's own skinning over the
// first rows next to it (the belt).
const hairJ: V[] = [], hairJP: V[] = [];
{
  const pathAt = (sArc: number): V => {
    let acc = 0;
    for (let i = 0; i < ponyPath.length - 1; i++) {
      const L = len(sub(ponyPath[i + 1], ponyPath[i]));
      if (sArc <= acc + L || i === ponyPath.length - 2) return lerp(ponyPath[i], ponyPath[i + 1], Math.min(1, (sArc - acc) / L));
      acc += L;
    }
    return ponyPath[ponyPath.length - 1];
  };
  const headT = (x: V): V => add(NP.head, mv(R.head, sub(x, J.head)));
  for (let k = 0; k <= NSEG; k++) hairJ.push(pathAt((k / NSEG) * ponyLen));
  hairJP.push(headT(hairJ[0]));
  for (let k = 1; k <= NSEG; k++) hairJP.push(add(hairJP[k - 1], mv(hairLevelR[k], sub(hairJ[k], hairJ[k - 1]))));
  // where along the ponytail a point is: a soft projection onto its path (samples every 1 cm,
  // weighted by closeness, 6 cm wide) so the answer changes smoothly through space
  const samples: [V, number][] = [];
  for (let sArc = 0; sArc <= ponyLen; sArc += 0.01) samples.push([pathAt(sArc), sArc]);
  const along = (x: V): number => {
    let best = 1e9;
    for (const [p] of samples) best = Math.min(best, len(sub(x, p)));
    let num = 0, den = 0;
    for (const [p, sArc] of samples) { const d = len(sub(x, p)) - best, w = Math.exp(-((d / 0.06) ** 2)); num += w * sArc; den += w; }
    return num / den;
  };
  const hairT = (x: V, sHair: number): V => {
    const sp = along(x), u = Math.min(1, sp / ponyLen) * NSEG;
    const r0 = Math.max(0, 1 - sHair / 0.03), r1 = Math.min(1, Math.max(0, 1 - sp / 0.07)), root = Math.max(r0, r1 * r1 * (3 - 2 * r1));
    let acc: V = [0, 0, 0], wsum = 0;
    for (let k = 1; k <= NSEG; k++) {
      const w = k === NSEG && u > NSEG - 0.5 ? 1 : Math.max(0, 1 - Math.abs(u - (k - 0.5)));
      if (!w) continue;
      acc = add(acc, mul(add(hairJP[k - 1], mv(hairLevelR[k], sub(x, hairJ[k - 1]))), w));
      wsum += w;
    }
    const bundle = wsum ? mul(acc, 1 / wsum) : headT(x);
    return lerp(bundle, headT(x), root);
  };
  // hops from the body over the cloth, for the blend at the belt (over joined edges: a flap that
  // only lay on the lunge thigh is not held by it)
  const hop = new Int32Array(NV).fill(99), q: number[] = [];
  for (let i = 0; i < NV; i++) if (!isCloth[i] && !isHair[i]) { hop[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) for (const j of link[q[h]]) if (hop[j] > hop[q[h]] + 1) { hop[j] = hop[q[h]] + 1; q.push(j); }
  for (let i = 0; i < NV; i++) {
    let x: V | null = null;
    if (isHair[i]) x = hairT(vp(i), hairS[i]);
    else if (isCloth[i]) {
      const rigid = add(NP.pelvis, mv(R.pelvis, sub(vp(i), J.pelvis))), f = Math.max(0, 1 - hop[i] / 6);
      x = lerp(rigid, [posed[i * 3], posed[i * 3 + 1], posed[i * 3 + 2]], f * f);
    }
    if (x) posed.set(x, i * 3);
  }
  // the hair chain joints where their hair now is
  for (const b of bones) if (b.kind === "hair" && b.name !== "hair_root") {
    NP[b.name] = hairT(b.pos, 1);
  }
  minY = 1e9;
  for (let i = 0; i < NV; i++) minY = Math.min(minY, posed[i * 3 + 1]);
}
// ── Delta mush at the body's joints ──────────────────────────────────────────────────────────
// Skinning alone pinches and bulges where a joint turns far (the drawing arm, the lunge). The
// mesh's fine detail (the difference between it and a heavily smoothed copy, in the smoothed
// surface's own frame) is carried onto a smoothed copy of the posed mesh, which has no kinks.
// Only where a vertex is shared between body bones; hair and cloth keep their skinned shape.
if (process.env.MUSH !== "0") {
  const t0 = Date.now();
  // over the joined edges only: a fused contact (fist on scarf) must not pull either side
  const off = new Uint32Array(NV + 1);
  for (let i = 0; i < NV; i++) off[i + 1] = off[i] + link[i].length;
  const nb = Uint32Array.from(link.flat());
  const IT = Number(process.env.MUSH_IT ?? 60);
  const smooth = (X: Float32Array): Float32Array => {
    let a = X.slice(), b = new Float32Array(X.length);
    for (let it = 0; it < IT; it++) {
      for (let i = 0; i < NV; i++) {
        const o0 = off[i], o1 = off[i + 1], n = o1 - o0;
        if (!n) { b[i * 3] = a[i * 3]; b[i * 3 + 1] = a[i * 3 + 1]; b[i * 3 + 2] = a[i * 3 + 2]; continue; }
        let x = 0, y = 0, z = 0;
        for (let k = o0; k < o1; k++) { const j = nb[k] * 3; x += a[j]; y += a[j + 1]; z += a[j + 2]; }
        b[i * 3] = 0.5 * a[i * 3] + (0.5 * x) / n; b[i * 3 + 1] = 0.5 * a[i * 3 + 1] + (0.5 * y) / n; b[i * 3 + 2] = 0.5 * a[i * 3 + 2] + (0.5 * z) / n;
      }
      [a, b] = [b, a];
    }
    return a;
  };
  // per-vertex frame of a smoothed surface: normal (area-weighted), tangent towards the first neighbour
  // (from the triangles whose edges are all joined: one spanning a contact would tilt both sides)
  const TJ: number[] = [];
  for (let t = 0; t < IDX.length; t += 3) if (joined(IDX[t], IDX[t + 1]) && joined(IDX[t + 1], IDX[t + 2]) && joined(IDX[t + 2], IDX[t])) TJ.push(IDX[t], IDX[t + 1], IDX[t + 2]);
  const frames = (S: Float32Array): Float32Array => {
    const N = new Float32Array(NV * 3), F = new Float32Array(NV * 9);
    for (let t = 0; t < TJ.length; t += 3) {
      const a = TJ[t] * 3, b = TJ[t + 1] * 3, c = TJ[t + 2] * 3;
      const e1x = S[b] - S[a], e1y = S[b + 1] - S[a + 1], e1z = S[b + 2] - S[a + 2];
      const e2x = S[c] - S[a], e2y = S[c + 1] - S[a + 1], e2z = S[c + 2] - S[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      for (const v of [a, b, c]) { N[v] += nx; N[v + 1] += ny; N[v + 2] += nz; }
    }
    for (let i = 0; i < NV; i++) {
      let n: V = nrm([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]);
      const j = nb[off[i]] ?? i;
      let tg: V = [S[j * 3] - S[i * 3], S[j * 3 + 1] - S[i * 3 + 1], S[j * 3 + 2] - S[i * 3 + 2]];
      tg = sub(tg, mul(n, dot(tg, n)));
      if (len(tg) < 1e-9) tg = perp(Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], n);
      tg = nrm(tg);
      if (len(n) < 0.5) n = [0, 1, 0];
      const bt = cross(n, tg);
      F.set([...tg, ...bt, ...n], i * 9);
    }
    return F;
  };
  // the mask: body vertices whose two strongest bones are both body bones, by how evenly they share
  const body = (b: number) => ["core", "twist", "soft", "face"].includes(bones[b].kind);
  let mask = new Float32Array(NV);
  for (let i = 0; i < NV; i++) {
    if (isHair[i] || isCloth[i] || !body(skinI[i * 4]) || !body(skinI[i * 4 + 1])) continue;
    mask[i] = Math.min(1, Math.max(0, (1 - skinW[i * 4]) * 3));
  }
  for (let it = 0; it < 8; it++) { // soften the mask's edge
    const m2 = new Float32Array(NV);
    for (let i = 0; i < NV; i++) { let s = mask[i], n = 1; for (let k = off[i]; k < off[i + 1]; k++) { s += mask[nb[k]]; n++; } m2[i] = s / n; }
    for (let i = 0; i < NV; i++) if (!isHair[i] && !isCloth[i]) mask[i] = Math.max(mask[i], m2[i]);
  }
  const S0 = smooth(P), S1 = smooth(posed);
  const F0 = frames(S0), F1 = frames(S1);
  let moved = 0;
  for (let i = 0; i < NV; i++) {
    const m = mask[i];
    if (m <= 0) continue;
    const d: V = [P[i * 3] - S0[i * 3], P[i * 3 + 1] - S0[i * 3 + 1], P[i * 3 + 2] - S0[i * 3 + 2]];
    const f0 = F0.subarray(i * 9, i * 9 + 9), f1 = F1.subarray(i * 9, i * 9 + 9);
    const lx = d[0] * f0[0] + d[1] * f0[1] + d[2] * f0[2], ly = d[0] * f0[3] + d[1] * f0[4] + d[2] * f0[5], lz = d[0] * f0[6] + d[1] * f0[7] + d[2] * f0[8];
    for (let k = 0; k < 3; k++) {
      const mushed = S1[i * 3 + k] + lx * f1[k] + ly * f1[3 + k] + lz * f1[6 + k];
      posed[i * 3 + k] += (mushed - posed[i * 3 + k]) * m;
    }
    moved++;
  }
  minY = 1e9;
  for (let i = 0; i < NV; i++) minY = Math.min(minY, posed[i * 3 + 1]);
  console.log(`delta mush: ${IT} rounds, ${moved} joint vertices, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
// ── Hair and cloth pushed out of her body ─────────────────────────────────────────────────────
// The body as capsules (each core bone's segment in the pose, its radius the median distance of the
// body vertices it carries); a hair or cloth vertex inside one is pushed out along the capsule's
// normal, and the push spreads to its neighbours so dreads and flaps bend round her as a whole.
if (process.env.PUSH !== "0") {
  const t0 = Date.now();
  // [bone, from joint, to joint, the bones whose vertices measure it]
  const SEG: [string, string, string, string[]][] = [
    ["pelvis", "pelvis", "spine01", ["pelvis"]], ["spine01", "spine01", "spine02", ["spine01"]], ["spine02", "spine02", "spine03", ["spine02"]],
    ["spine03", "spine03", "chest", ["spine03"]], ["chest", "chest", "neck01", ["chest", "breast_l", "breast_r"]], ["neck01", "neck01", "head", ["neck01", "neck02"]],
    ...(["l", "r"].flatMap((s) => [
      [`upperarm_${s}`, `upperarm_${s}`, `lowerarm_${s}`, [`upperarm_${s}`, `upperarm_twist_01_${s}`, `upperarm_twist_02_${s}`]],
      [`lowerarm_${s}`, `lowerarm_${s}`, `hand_${s}`, [`lowerarm_${s}`, `lowerarm_twist_01_${s}`, `lowerarm_twist_02_${s}`]],
      [`thigh_${s}`, `thigh_${s}`, `calf_${s}`, [`thigh_${s}`, `thigh_twist_01_${s}`]],
      [`calf_${s}`, `calf_${s}`, `foot_${s}`, [`calf_${s}`, `calf_twist_01_${s}`]],
    ]) as [string, string, string, string[]][]),
  ];
  const caps = SEG.map(([n, a, b, fam]) => {
    const ids = new Set(fam.map((x) => BI[x]));
    // a thigh's capsule starts a third of the way down: round the hip joint the skirt is held at the
    // belt, and the thigh turns about that joint, so it only sweeps through the cloth lower down
    const from = n.startsWith("thigh") ? 0.33 : 0;
    const A = lerp(bones[BI[a]].pos, bones[BI[b]].pos, from), Bp = bones[BI[b]].pos;
    const ds: number[] = [];
    for (let i = 0; i < NV; i++) if (!isHair[i] && !isCloth[i] && ids.has(skinI[i * 4]) && skinW[i * 4] > 0.3) {
      const [d, t] = segDist(vp(i), bones[BI[a]].pos, Bp);
      if (t >= from) ds.push(d);
    }
    ds.sort((x, y) => x - y);
    const r = ds.length > 20 ? ds[Math.floor(ds.length * 0.5)] : 0.04;
    if (ds.length <= 20) console.log(`capsule ${n}: only ${ds.length} vertices`);
    void A;
    return { n, a: lerp(NP[a], NP[b], from), b: NP[b], r };
  });
  // which capsules each class rests against: cloth hangs from the pelvis as sculpted, so only the
  // legs (which moved under it) push it; the hair against everything but the pelvis
  const legCap = caps.map((c) => /^(thigh|calf)/.test(c.n)), hairCap = caps.map((c) => c.n !== "pelvis" && process.env.HAIRPUSH !== "0");
  const free = new Uint8Array(NV);
  for (let i = 0; i < NV; i++) free[i] = isHair[i] || isCloth[i] ? 1 : 0;
  // held: the body, and the first rows of hair and cloth next to it over joined edges (the scalp, the belt)
  const hops = new Int32Array(NV).fill(1 << 20), queue: number[] = [];
  for (let i = 0; i < NV; i++) if (!free[i]) { hops[i] = 0; queue.push(i); }
  for (let h = 0; h < queue.length; h++) for (const j of link[queue[h]]) if (hops[j] > hops[queue[h]] + 1) { hops[j] = hops[queue[h]] + 1; queue.push(j); }
  const wt = new Float32Array(NV);
  for (let i = 0; i < NV; i++) wt[i] = free[i] && hops[i] >= 3 ? 1 : 0;
  // constraints: every joined edge keeps its length, and every pair across two triangles its
  // distance (the bend), as they stand before the push (the sculpt's shape, turned)
  const X = posed;
  const dist = (a: number, b: number) => Math.hypot(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]);
  const C: number[] = [];
  const opp = new Map<number, number[]>();
  for (let t = 0; t < IDX.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = IDX[t + k], b = IDX[t + ((k + 1) % 3)], c = IDX[t + ((k + 2) % 3)];
    if (!wt[a] && !wt[b] && !wt[c]) continue;
    const key = a < b ? a * NV + b : b * NV + a;
    const o = opp.get(key);
    if (o) o.push(c); else opp.set(key, [c]);
  }
  for (const [key, o] of opp) {
    const a = Math.floor(key / NV), b = key % NV;
    if (!joined(a, b)) continue;
    if (wt[a] || wt[b]) C.push(a, b, dist(a, b), 1);
    if (o.length === 2 && joined(o[0], a) && joined(o[1], a) && (wt[o[0]] || wt[o[1]])) C.push(o[0], o[1], dist(o[0], o[1]), 0.5);
  }
  const margin = 0.006;
  // capsules as flat numbers (a, b - a, |b - a|², r) for a tight loop
  const CA = caps.map((c) => [c.a[0], c.a[1], c.a[2], c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2], 0, c.r + margin]);
  for (const c of CA) c[6] = c[3] * c[3] + c[4] * c[4] + c[5] * c[5] || 1;
  const collide = (): number => {
    let n = 0;
    for (let i = 0; i < NV; i++) {
      if (!wt[i]) continue;
      const which = isHair[i] ? hairCap : legCap;
      for (let c = 0; c < CA.length; c++) {
        if (!which[c]) continue;
        const k = CA[c], px = X[i * 3] - k[0], py = X[i * 3 + 1] - k[1], pz = X[i * 3 + 2] - k[2];
        const t = Math.max(0, Math.min(1, (px * k[3] + py * k[4] + pz * k[5]) / k[6]));
        const dx = px - k[3] * t, dy = py - k[4] * t, dz = pz - k[5] * t, d = Math.hypot(dx, dy, dz), pen = k[7] - d;
        if (pen <= 0 || d < 1e-9) continue;
        X[i * 3] += (dx / d) * pen; X[i * 3 + 1] += (dy / d) * pen; X[i * 3 + 2] += (dz / d) * pen;
        n++;
      }
    }
    return n;
  };
  const CC = Float64Array.from(C);
  const X0 = X.slice();
  console.log(`push-out: set up in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // long-range tethers: no cloth vertex gets farther (straight) from its nearest held vertex than
  // the way over the cloth between them was in the sculpt, so a long panel cannot stretch however
  // few sweeps reach its end
  const anchor = new Int32Array(NV).fill(-1), geo = new Float64Array(NV).fill(Infinity);
  {
    const hp = new Heap();
    for (let i = 0; i < NV; i++) if (isCloth[i] && !wt[i]) { anchor[i] = i; geo[i] = 0; hp.push(0, i); }
    while (hp.size) {
      const [d, v] = hp.pop();
      if (d > geo[v]) continue;
      for (const w of link[v]) {
        if (!isCloth[w]) continue;
        const nd = d + dist(v, w);
        if (nd < geo[w]) { geo[w] = nd; anchor[w] = anchor[v]; hp.push(nd, w); }
      }
    }
  }
  const tether = () => {
    for (let i = 0; i < NV; i++) {
      if (!wt[i] || !isCloth[i] || anchor[i] < 0) continue;
      const a = anchor[i], dx = X[i * 3] - X[a * 3], dy = X[i * 3 + 1] - X[a * 3 + 1], dz = X[i * 3 + 2] - X[a * 3 + 2], l = Math.hypot(dx, dy, dz);
      if (l <= geo[i] || l < 1e-9) continue;
      const f = geo[i] / l;
      X[i * 3] = X[a * 3] + dx * f; X[i * 3 + 1] = X[a * 3 + 1] + dy * f; X[i * 3 + 2] = X[a * 3 + 2] + dz * f;
    }
  };
  const ROUNDS = Number(process.env.PUSH_IT ?? 120), DROP = Number(process.env.CLOTH_DROP ?? 0.003), SWEEPS = Number(process.env.SWEEPS ?? 6);
  // (in a function of its own: V8 leaves the module's huge top level unoptimised)
  const relax = (): number => {
    let last = 0;
    for (let round = 0; round < ROUNDS; round++) {
      // cloth settles a little lower each round (quasi-static gravity; the lengths hold it up)
      if (DROP) for (let i = 0; i < NV; i++) if (wt[i] && isCloth[i]) X[i * 3 + 1] -= DROP;
      if (DROP) tether();
      last = collide();
      if (!last && round && !DROP) break;
      for (let sweep = 0; sweep < SWEEPS; sweep++) for (let k = 0; k < CC.length; k += 4) {
        const a = CC[k], b = CC[k + 1], L = CC[k + 2], st = CC[k + 3], wa = wt[a], wb = wt[b];
        if (wa + wb === 0) continue;
        const dx = X[b * 3] - X[a * 3], dy = X[b * 3 + 1] - X[a * 3 + 1], dz = X[b * 3 + 2] - X[a * 3 + 2];
        const l = Math.hypot(dx, dy, dz);
        if (l < 1e-9) continue;
        const f = (st * (l - L)) / (l * (wa + wb));
        X[a * 3] += wa * f * dx; X[a * 3 + 1] += wa * f * dy; X[a * 3 + 2] += wa * f * dz;
        X[b * 3] -= wb * f * dx; X[b * 3 + 1] -= wb * f * dy; X[b * 3 + 2] -= wb * f * dz;
      }
    }
    return last;
  };
  let last = relax();
  last = collide();
  {
    const st = (f: (i: number) => boolean) => { let n = 0, big = 0, mx = 0; for (let i = 0; i < NV; i++) if (f(i)) { const d = Math.hypot(X[i * 3] - X0[i * 3], X[i * 3 + 1] - X0[i * 3 + 1], X[i * 3 + 2] - X0[i * 3 + 2]); if (d > 0.01) big++; mx = Math.max(mx, d); n++; } return `${big}/${n} moved >1 cm, max ${(mx * 100).toFixed(1)} cm`; };
    console.log(`push-out: hair ${st((i) => !!isHair[i])}; cloth ${st((i) => !!isCloth[i])}`);
  }
  // the hair and skirt chain joints go where the strands they carry now hang (each by the mean move
  // of its vertices, weighted by how much it carries them), so the springs swing them about there
  {
    const acc = new Map<number, number[]>();
    for (let i = 0; i < NV; i++) {
      if (!free[i]) continue;
      for (let k = 0; k < 4; k++) {
        const b = skinI[i * 4 + k], w = skinW[i * 4 + k];
        if (w < 0.05 || (bones[b].kind !== "cloth" && bones[b].kind !== "hair")) continue;
        const a = acc.get(b) ?? acc.set(b, [0, 0, 0, 0]).get(b)!;
        for (let j = 0; j < 3; j++) a[j] += w * (X[i * 3 + j] - X0[i * 3 + j]);
        a[3] += w;
      }
    }
    for (const [b, a] of acc) if (a[3] > 0) NP[bones[b].name] = add(NP[bones[b].name], [a[0] / a[3], a[1] / a[3], a[2] / a[3]]);
  }
  // nothing below her soles
  let sole = 1e9;
  for (let i = 0; i < NV; i++) if (!free[i]) sole = Math.min(sole, posed[i * 3 + 1]);
  for (let i = 0; i < NV; i++) if (free[i] && posed[i * 3 + 1] < sole + 0.003) posed[i * 3 + 1] = sole + 0.003;
  minY = sole;
  console.log(`push-out: ${caps.map((c) => `${c.n} ${(c.r * 100).toFixed(1)}`).join(", ")} cm; ${C.length / 4} length constraints; ${last} pushed in the last round (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

// ── The skirt follows the thighs from where it now hangs ──────────────────────────────────────
// (the share worked out above came from the sculpted lunge, where flaps lay on the raised thigh;
// from the standing pose the moves start, so it is measured again there: up to 70% next to a
// thigh, none 7 cm off it, and only above the knee)
if (process.env.LEG_REST !== "0") {
  const thighs = ["l", "r"].map((s) => ({ b: [BI[`thigh_${s}`], BI[`thigh_twist_01_${s}`]], a: NP[`thigh_${s}`], k: NP[`calf_${s}`], r: 0.08 }));
  let n = 0;
  for (let i = 0; i < NV; i++) {
    if (!isCloth[i]) continue;
    const o = i * 4, p: V = [posed[i * 3], posed[i * 3 + 1], posed[i * 3 + 2]];
    // drop the old thigh share
    let rest = 0;
    for (let k = 0; k < 4; k++) if (thighs.some((t) => t.b.includes(skinI[o + k]))) skinW[o + k] = 0; else rest += skinW[o + k];
    if (rest < 1e-6) { skinI[o] = BI.pelvis; skinW[o] = 1; rest = 1; for (let k = 1; k < 4; k++) skinW[o + k] = 0; }
    for (let k = 0; k < 4; k++) skinW[o + k] /= rest;
    // the nearest thigh, from here
    let best = 1e9, bt = thighs[0], kt = 0;
    for (const t of thighs) { const [d, u] = segDist(p, t.a, t.k); if (d - t.r < best) { best = d - t.r; bt = t; kt = u; } }
    const inf = 0.7 * Math.min(1, Math.max(0, 1 - best / Number(process.env.LEG_REACH ?? 0.07))) * Math.min(1, Math.max(0, (0.92 - kt) / 0.2));
    if (inf <= 0) continue;
    // into the weakest slot
    let m = 0;
    for (let k = 1; k < 4; k++) if (skinW[o + k] < skinW[o + m]) m = k;
    for (let k = 0; k < 4; k++) skinW[o + k] *= 1 - inf;
    skinI[o + m] = bt.b[0];
    skinW[o + m] += inf;
    let s2 = 0;
    for (let k = 0; k < 4; k++) s2 += skinW[o + k];
    for (let k = 0; k < 4; k++) skinW[o + k] /= s2;
    n++;
  }
  console.log(`skirt: ${n} cloth vertices follow a thigh, measured where they hang`);
}

// ── Hair and cloth settle under gravity, resting on her body ────────────────────────────────────
if (process.env.DRAPE === "1") {
  const before = posed.slice();
  const free = new Uint8Array(NV);
  for (let i = 0; i < NV; i++) free[i] = isHair[i] || isCloth[i] ? 1 : 0;
  // the ponytail's root (the gathered hair at the crown) stays as the head holds it
  for (let i = 0; i < NV; i++) if (isHair[i] && pathDist(P.subarray(i * 3, i * 3 + 3) as unknown as V, ponyPath)[1] < Number(process.env.HAIR_HOLD ?? 0.07)) free[i] = 0;
  drape(posed, P, IDX, free, { steps: Number(process.env.DRAPE_STEPS ?? 160), bend: Number(process.env.DRAPE_BEND ?? 0.6), rootHops: 3 });
  // the chain joints follow the vertices they carry
  const sum = new Map<number, number[]>();
  for (let i = 0; i < NV; i++) {
    const b = skinI[i * 4];
    if (!["hair", "cloth"].includes(bones[b].kind) || skinW[i * 4] < 0.5) continue;
    const s0 = sum.get(b) ?? [0, 0, 0, 0];
    for (let k = 0; k < 3; k++) s0[k] += posed[i * 3 + k] - before[i * 3 + k];
    s0[3]++;
    sum.set(b, s0);
  }
  for (const [b, s0] of sum) NP[bones[b].name] = add(NP[bones[b].name], [s0[0] / s0[3], s0[1] / s0[3], s0[2] / s0[3]]);
  minY = 1e9;
  for (let i = 0; i < NV; i++) minY = Math.min(minY, posed[i * 3 + 1]);
}

// ── The mesh being rigged: wrapped on this posed lobby mesh, its weights carried the same way ───
if (LOD !== "hero") {
  const t0 = Date.now();
  const tg = await loadLod(LOD);
  // the cage: lobby faces that hold together in the pose (none across a contact, none torn open),
  // so a dense vertex never binds into the gap between two parts that have moved apart
  const el2 = (X: Float32Array, a: number, b: number) => Math.hypot(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]);
  const cageL: number[] = [];
  for (let t = 0; t < IDX.length; t += 3) {
    const v = [IDX[t], IDX[t + 1], IDX[t + 2]];
    let ok = true;
    for (let k = 0; k < 3 && ok; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      if (!joined(a, b) || el2(posed, a, b) > 2.5 * Math.max(el2(P, a, b), 1e-5)) ok = false;
    }
    if (ok) cageL.push(...v);
  }
  const CAGE = Uint32Array.from(cageL);
  console.log(`cage: ${CAGE.length / 3} of ${IDX.length / 3} lobby faces hold together`);
  const wb = wrapBind(P, CAGE, tg.P, LOD === "full" ? { dense: FULL_LAB, cage: LAB } : undefined);
  const tNV = tg.P.length / 3;
  const tI = new Uint16Array(tNV * 4), tW = new Float32Array(tNV * 4), tH = new Uint8Array(tNV), tC = new Uint8Array(tNV);
  const acc = new Map<number, number>();
  for (let i = 0; i < tNV; i++) {
    const f = wb.face[i], c = [CAGE[f * 3], CAGE[f * 3 + 1], CAGE[f * 3 + 2]], bw = [wb.bary[i * 3], wb.bary[i * 3 + 1], wb.bary[i * 3 + 2]];
    acc.clear();
    let h = 0, cl = 0;
    for (let k = 0; k < 3; k++) {
      h += bw[k] * isHair[c[k]];
      cl += bw[k] * isCloth[c[k]];
      for (let j = 0; j < 4; j++) {
        const w = skinW[c[k] * 4 + j] * bw[k];
        if (w > 0) acc.set(skinI[c[k] * 4 + j], (acc.get(skinI[c[k] * 4 + j]) ?? 0) + w);
      }
    }
    const top = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const s = top.reduce((x, y) => x + y[1], 0) || 1;
    top.forEach(([b, w], k) => { tI[i * 4 + k] = b; tW[i * 4 + k] = w / s; });
    tH[i] = h > 0.5 ? 1 : 0;
    tC[i] = cl > 0.5 ? 1 : 0;
  }
  const tPosed = wrapApply(wb, CAGE, P, posed);
  const tI0 = CAGE;
  console.log(`${LOD}: ${tNV} verts wrapped on the posed lobby mesh, weights carried (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  P = tg.P; IDX = tg.I; NV = tNV; skinI = tI; skinW = tW; isHair = tH; isCloth = tC; posed = tPosed;
  if (LOD === "full") {
    LAB = FULL_LAB.slice();
    for (let i = 0; i < NV; i++) { const h = hangs(LAB[i], vp(i)); isHair[i] = h && LAB[i] === L.hair ? 1 : 0; isCloth[i] = h && LAB[i] !== L.hair ? 1 : 0; }
  } else {
    const lab2 = new Uint8Array(NV);
    for (let i = 0; i < NV; i++) { const f = wb.face[i], c = [tI0[f * 3], tI0[f * 3 + 1], tI0[f * 3 + 2]], b = [wb.bary[i * 3], wb.bary[i * 3 + 1], wb.bary[i * 3 + 2]]; lab2[i] = LAB[c[b.indexOf(Math.max(...b))]]; }
    LAB = lab2;
  }
  minY = 1e9;
  for (let i = 0; i < NV; i++) minY = Math.min(minY, posed[i * 3 + 1]);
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
// ── Cut where hair or cloth only touches her ──────────────────────────────────────────────────
// The sculpt is one fused surface: where a dread lies on her shoulder or a flap on her leg, the two
// are joined by a seam of triangles that would stretch as soon as they part. Those seams go (the
// hair stays joined at the scalp, the cloth at the belt), and so does any triangle the standing
// pose stretched to more than 2.5 times its sculpted size.
let keptIdx: Uint32Array;
let tornMark = new Uint8Array(0);
{
  const kept: number[] = [];
  let seams = 0, torn = 0;
  const tornBy: Record<string, number> = {}, tornY = new Array(10).fill(0);
  tornMark = new Uint8Array(NV);
  const cls = (i: number) => (isHair[i] ? 1 : isCloth[i] ? 2 : 0);
  // body parts, for telling a fused contact (two parts pulled apart) from skin that just stretched
  const part = (i: number): string => {
    if (isHair[i]) return "hair";
    if (isCloth[i]) return "cloth";
    const n = bones[skinI[i * 4]].name.replace(/_twist_0\d/, "");
    const limb = /^(index|middle|ring|pinky|thumb|hand)/.test(n) ? `hand${n.slice(-2)}` : /^(head|jaw|neck)/.test(n) ? "head" : /^(pelvis|spine|chest|breast|clavicle)/.test(n) ? "torso" : n;
    return `${SEG.labels[LAB[i]]}:${limb}`;
  };
  const el = (X: Float32Array, a: number, b: number) => Math.hypot(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]);
  for (let t = 0; t < IDX.length; t += 3) {
    const v = [IDX[t], IDX[t + 1], IDX[t + 2]], c = v.map(cls);
    if (c[0] !== c[1] || c[1] !== c[2]) {
      const hairSeam = c.includes(1) && v.some((i, k) => c[k] !== 1 && len(sub(vp(i), hc)) > 0.16);
      const clothSeam = c.includes(2) && v.some((i, k) => c[k] !== 2 && vp(i)[1] < 0.85 && legD(vp(i)) < 0.03);
      if (hairSeam || clothSeam) { seams++; for (const x of v) tornMark[x] = 1; continue; }
    }
    let worst = 0;
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], r = el(P, a, b) * SCALE;
      if (r > 1e-5) worst = Math.max(worst, el(posed, a, b) / r);
    }
    const parts = new Set(v.map(part));
    if ((worst > 2 && parts.size > 1) || worst > Number(process.env.TEAR ?? 4)) {
      torn++;
      for (const x of v) tornMark[x] = 1;
      if (process.env.TORN) { const k = c.join(""); tornBy[k] = (tornBy[k] ?? 0) + 1; const y = vp(v[0])[1]; tornY[Math.min(9, Math.floor(y * 5))]++; }
      continue;
    }
    kept.push(...v);
  }
  // Shards: a small island the cuts freed from a bigger piece (a fingertip's skin left on the scarf,
  // a scrap of hem on the thigh) would float where its own weights put it. Each is carried instead,
  // rigidly, by the piece it was cut from (the side it shares most cut edges with, turned by that
  // side's bone), and the cut faces that fit again once it is home are put back.
  {
    const par = new Int32Array(NV).map((_, i) => i);
    const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < kept.length; t += 3) { const a = find(kept[t]), b = find(kept[t + 1]); par[b] = a; par[find(kept[t + 2])] = a; }
    const size = new Map<number, number>();
    for (let t = 0; t < kept.length; t += 3) { const r = find(kept[t]); size.set(r, (size.get(r) ?? 0) + 1); }
    const all = new Uint8Array(NV);
    for (let t = 0; t < kept.length; t++) all[kept[t]] = 1;
    // the cut faces, by vertex
    const cutF: number[] = [];
    {
      const keyT = (a: number, b: number, c: number) => `${a},${b},${c}`;
      const keptSet = new Set<string>();
      for (let t = 0; t < kept.length; t += 3) keptSet.add(keyT(kept[t], kept[t + 1], kept[t + 2]));
      for (let t = 0; t < IDX.length; t += 3) if (!keptSet.has(keyT(IDX[t], IDX[t + 1], IDX[t + 2]))) cutF.push(t);
    }
    const cutAt = new Map<number, number[]>();
    for (const t of cutF) for (let k = 0; k < 3; k++) (cutAt.get(IDX[t + k]) ?? cutAt.set(IDX[t + k], []).get(IDX[t + k])!).push(t);
    const maxShard = LOD === "full" ? 400 : LOD === "hero" ? 60 : 20;
    const members = new Map<number, number[]>();
    for (let i = 0; i < NV; i++) if (all[i]) { const r = find(i); if ((size.get(r) ?? 0) <= maxShard) (members.get(r) ?? members.set(r, []).get(r)!).push(i); }
    let homed = 0, back = 0;
    const restored: number[] = [];
    for (const [r, S] of members) {
      const inS = new Set(S);
      // the pieces across its cut faces, by how many cut edges each shares
      const votes = new Map<number, number>();
      for (const v of S) for (const t of cutAt.get(v) ?? []) for (let k = 0; k < 3; k++) {
        const w = IDX[t + k];
        if (inS.has(w) || !all[w]) continue;
        const rw = find(w);
        if ((size.get(rw) ?? 0) <= (size.get(r) ?? 0)) continue;
        votes.set(rw, (votes.get(rw) ?? 0) + 1);
      }
      if (!votes.size) continue;
      const home = [...votes].sort((a, b) => b[1] - a[1])[0][0];
      const Bset = new Set<number>();
      for (const v of S) for (const t of cutAt.get(v) ?? []) for (let k = 0; k < 3; k++) { const w = IDX[t + k]; if (!inS.has(w) && all[w] && find(w) === home) Bset.add(w); }
      const B = [...Bset];
      // the home side's bone (its vertices' strongest), its turn from the sculpt to the stance
      const bv = new Map<number, number>();
      for (const w of B) bv.set(skinI[w * 4], (bv.get(skinI[w * 4]) ?? 0) + 1);
      const bone = [...bv].sort((a, b) => b[1] - a[1])[0][0];
      const Rm = R[bones[bone].name] ?? I3;
      const c0: V = [0, 0, 0], c1: V = [0, 0, 0];
      for (const w of B) for (let k = 0; k < 3; k++) { c0[k] += P[w * 3 + k] / B.length; c1[k] += posed[w * 3 + k] / B.length; }
      for (const v of S) {
        const d = mv(Rm, sub(vp(v), c0));
        for (let k = 0; k < 3; k++) posed[v * 3 + k] = c1[k] + d[k] * SCALE;
        // and it moves with that side from here on: the weights of its nearest home vertex
        let best = B[0], bd = 1e9;
        for (const w of B) { const dd = len(sub(vp(v), vp(w))); if (dd < bd) { bd = dd; best = w; } }
        for (let k = 0; k < 4; k++) { skinI[v * 4 + k] = skinI[best * 4 + k]; skinW[v * 4 + k] = skinW[best * 4 + k]; }
        tornMark[v] = 1;
      }
      homed++;
      // cut faces between the shard and its home that are no longer stretched
      for (const v of S) for (const t of cutAt.get(v) ?? []) {
        const tv = [IDX[t], IDX[t + 1], IDX[t + 2]];
        if (!tv.every((x) => inS.has(x) || Bset.has(x))) continue;
        let worst = 0;
        for (let k = 0; k < 3; k++) { const a = tv[k], b = tv[(k + 1) % 3], r0 = el(P, a, b) * SCALE; if (r0 > 1e-5) worst = Math.max(worst, el(posed, a, b) / r0); }
        if (worst < 1.6) { restored.push(t); }
      }
    }
    const uniq = [...new Set(restored)];
    for (const t of uniq) { kept.push(IDX[t], IDX[t + 1], IDX[t + 2]); back++; }
    console.log(`shards: ${homed} small islands carried home with the piece they were cut from, ${back} cut faces put back`);
  }
  keptIdx = Uint32Array.from(kept);
  console.log(`cut: ${seams} seam triangles where hair or cloth touches her, ${torn} stretched past 2× between two parts or 4× anywhere`);
  if (process.env.TORN) console.log("torn by class (0 body 1 hair 2 cloth):", JSON.stringify(tornBy), "by sculpt height (0.2 m bands):", tornY.join(" "));
}

// ── Despike the cut rims (standing pose only) ─────────────────────────────────────────────────
// Where the sculpt's parts were fused (a skirt's hem into a thigh, a fist into the sash) the cut
// leaves slivers: fins and teeth of skin that stick out of the surface once the parts move apart.
// Near a cut, any vertex standing out from its neighbours by more than half their spacing is drawn
// back towards them, a few rounds. The sculpted pose keeps its shape untouched.
if (process.env.DESPIKE !== "0") {
  const nb: number[][] = Array.from({ length: NV }, () => []);
  for (let t = 0; t < keptIdx.length; t += 3) for (let k = 0; k < 3; k++) { const a = keptIdx[t + k], b = keptIdx[t + (k + 1) % 3]; nb[a].push(b); nb[b].push(a); }
  for (let i = 0; i < NV; i++) nb[i] = [...new Set(nb[i])];
  const near = new Int32Array(NV).fill(99), q: number[] = [];
  for (let i = 0; i < NV; i++) if (tornMark[i]) { near[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) { const v = q[h]; if (near[v] >= 4) continue; for (const w of nb[v]) if (near[w] > near[v] + 1) { near[w] = near[v] + 1; q.push(w); } }
  let moved = 0;
  const X = posed;
  for (let round = 0; round < 6; round++) {
    let m = 0;
    for (let i = 0; i < NV; i++) {
      if (near[i] > 4 || nb[i].length < 2 || isHair[i]) continue;
      const c = [0, 0, 0];
      let e = 0;
      for (const w of nb[i]) { for (let k = 0; k < 3; k++) c[k] += X[w * 3 + k] / nb[i].length; e += Math.hypot(X[w * 3] - X[i * 3], X[w * 3 + 1] - X[i * 3 + 1], X[w * 3 + 2] - X[i * 3 + 2]) / nb[i].length; }
      const d = Math.hypot(c[0] - X[i * 3], c[1] - X[i * 3 + 1], c[2] - X[i * 3 + 2]);
      if (d <= 0.5 * e) continue;
      const f = 1 - (0.5 * e) / d;
      for (let k = 0; k < 3; k++) X[i * 3 + k] += (c[k] - X[i * 3 + k]) * f;
      m++;
    }
    moved += m;
    if (!m) break;
  }
  console.log(`despike: ${moved} moves near the cuts`);
}

// ── Close the holes the cuts left, each side on its own ────────────────────────────────────────
// A cut seam leaves a hole whose rim may run along two parts that have since moved apart (the fist
// and the scarf it was fused to). The rim is split into runs by body part and each run is closed
// with a fan round its centre, so each part is sealed without a skin stretched between them.
{
  const region = (i: number): string => {
    if (isHair[i]) return "hair";
    if (isCloth[i]) return "cloth";
    const n = bones[skinI[i * 4]].name;
    const side = n.endsWith("_l") ? "l" : n.endsWith("_r") ? "r" : "";
    if (/^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(n)) return `arm_${side}`;
    if (/^(thigh|calf|foot|ball)/.test(n)) return `leg_${side}`;
    if (/^(head|jaw|neck)/.test(n)) return "head";
    return "torso";
  };
  // the rim: edges used by one kept triangle, joined into loops
  const use = new Map<number, number>(), key = (a: number, b: number) => (a < b ? a * NV + b : b * NV + a);
  for (let t = 0; t < keptIdx.length; t += 3) for (let k = 0; k < 3; k++) { const e = key(keptIdx[t + k], keptIdx[t + (k + 1) % 3]); use.set(e, (use.get(e) ?? 0) + 1); }
  const next = new Map<number, number[]>();
  for (let t = 0; t < keptIdx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = keptIdx[t + k], b = keptIdx[t + (k + 1) % 3];
    if (use.get(key(a, b)) === 1) { const l = next.get(b) ?? []; l.push(a); next.set(b, l); } // walk the rim against the winding
  }
  const seen = new Set<number>(), loops: number[][] = [];
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [start];
    seen.add(start);
    let cur = start;
    for (let guard = 0; guard < 20000; guard++) {
      const n = (next.get(cur) ?? []).find((x) => !seen.has(x) || (x === start && loop.length > 2));
      if (n === undefined || n === start) break;
      loop.push(n); seen.add(n); cur = n;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  const extraL: number[] = [], extraP: number[] = [], extraR: number[] = [], extraI: number[] = [], extraW: number[] = [], extraH: number[] = [], extraC: number[] = [], add2: number[] = [];
  let fans = 0;
  const MASKJ = JSON.parse(readFileSync("tools/operator/archer-mask.json", "utf8")) as { nofill?: [V, number][] };
  const deferred = (MASKJ.nofill ?? []).map(([c, r]) => [[c[0], c[1] + 0.95, c[2]] as V, r] as const);
  // the rim vertices' neighbours on the surface
  const rimNb = new Map<number, Set<number>>();
  for (let t = 0; t < keptIdx.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = keptIdx[t + k];
    if (!next.has(v)) continue;
    const s2 = rimNb.get(v) ?? rimNb.set(v, new Set()).get(v)!;
    s2.add(keptIdx[t + (k + 1) % 3]); s2.add(keptIdx[t + (k + 2) % 3]);
  }
  for (const loop of loops) {
    // only holes the cuts made, and those the clean-up left for here
    if (!loop.some((v) => tornMark[v]) && !loop.some((v) => deferred.some(([c, r]) => len(sub(vp(v), c)) < r))) continue;
    const regs = loop.map(region);
    // split into runs of one region (rotated so a run does not wrap round the end)
    let s0 = regs.findIndex((r, k) => r !== regs[(k + regs.length - 1) % regs.length]);
    if (s0 < 0) s0 = 0;
    const runs: number[][] = [];
    for (let k = 0; k < loop.length; k++) {
      const v = loop[(s0 + k) % loop.length], r = regs[(s0 + k) % loop.length];
      if (!runs.length || region(runs[runs.length - 1][0]) !== r) runs.push([]);
      runs[runs.length - 1].push(v);
    }
    for (const run of runs) {
      if (run.length < 3) continue;
      // a run closes on itself; the patch's new vertices take the run's weights, averaged
      const patch = fillHole(run, NV + extraP.length / 3, [P, posed], (x) => [...(rimNb.get(x) ?? [])]);
      extraP.push(...patch.verts[0]); extraR.push(...patch.verts[1]);
      const acc = new Map<number, number>();
      for (const v of run) for (let j = 0; j < 4; j++) acc.set(skinI[v * 4 + j], (acc.get(skinI[v * 4 + j]) ?? 0) + skinW[v * 4 + j]);
      const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), ts = top.reduce((a, x) => a + x[1], 0) || 1;
      for (let k = 0; k < patch.count; k++) {
        for (let j = 0; j < 4; j++) extraW.push(top[j] ? top[j][0] : 0, top[j] ? top[j][1] / ts : 0);
        extraH.push(isHair[run[0]]); extraC.push(isCloth[run[0]]); extraL.push(LAB[run[0]]);
      }
      extraI.push(...patch.tris);
      fans++;
    }
    add2.push(loop.length);
  }
  if (fans) {
    const n2 = NV + extraP.length / 3;
    const grow = <T extends Float32Array | Uint8Array | Uint16Array>(a: T, per: number, extra: number[], C: new (n: number) => T): T => { const b = new C(n2 * per); b.set(a); b.set(extra, NV * per); return b; };
    P = grow(P, 3, extraP, Float32Array);
    posed = grow(posed, 3, extraR, Float32Array);
    skinI = grow(skinI, 4, extraW.filter((_, k) => k % 2 === 0), Uint16Array);
    skinW = grow(skinW, 4, extraW.filter((_, k) => k % 2 === 1), Float32Array);
    isHair = grow(isHair, 1, extraH, Uint8Array);
    isCloth = grow(isCloth, 1, extraC, Uint8Array);
    tornMark = grow(tornMark, 1, new Array(n2 - NV).fill(0), Uint8Array);
    LAB = grow(LAB, 1, extraL, Uint8Array);
    keptIdx = Uint32Array.from([...keptIdx, ...extraI]);
    NV = n2;
  }
  console.log(`holes: ${add2.length} cut holes closed with ${fans} faired patches (${extraI.length / 3} triangles)`);
}

// ── The hidden body: hips and upper thighs under the skirt (tools/operator/under.ts) ────────────
// Fitted in the standing pose to her own waist and thigh stumps; skinned to the pelvis and thighs;
// painted as dark shorts (part 16). Its sculpted-pose positions are the standing ones turned back
// by the same bones, so the archer pose has it too (under the skirt).
if (process.env.UNDER !== "0") {
  const t0 = Date.now();
  const rp = (i: number): V => [posed[i * 3], posed[i * 3 + 1], posed[i * 3 + 2]], rpAt = rp;
  const body = (i: number) => !isHair[i] && !isCloth[i];
  const pel = NP.pelvis;
  // the thighs: each stump's top (its highest skin carried by that thigh) and its radius just below
  const legs = (["l", "r"] as const).map((s) => {
    const fam = new Set([BI[`thigh_${s}`], BI[`thigh_twist_01_${s}`]]), A = NP[`thigh_${s}`], K = NP[`calf_${s}`];
    // (the leg's own surface only: skin and wraps on that thigh, near its axis)
    const own = (i: number) => body(i) && fam.has(skinI[i * 4]) && (LAB[i] === L.skin || LAB[i] === L.wraps) && segDist(rp(i), A, K)[0] < 0.13;
    // the top: the highest of two 1 cm slices in a row that both cut a real ring of its surface
    const bins = new Array(60).fill(0);
    for (let i = 0; i < NV; i++) if (own(i)) { const b = Math.floor((A[1] - posed[i * 3 + 1]) / 0.01); if (b >= 0 && b < 60) bins[b]++; }
    const knee = Math.min(59, Math.floor((A[1] - K[1]) / 0.01));
    if (process.env.UNDER_DEBUG) console.log(`thigh_${s} slices from the hip down:`, bins.slice(0, knee + 2).join(" "));
    let top = K[1];
    for (let b = 0; b < knee; b++) if (bins[b] >= 5 && bins[b + 1] >= 5) { top = A[1] - b * 0.01; break; }
    const ds: number[] = [];
    for (let i = 0; i < NV; i++) if (own(i) && posed[i * 3 + 1] > top - 0.07 && posed[i * 3 + 1] < top - 0.03) ds.push(segDist(rp(i), A, K)[0]);
    ds.sort((a, b) => a - b);
    const r = ds.length ? ds[Math.floor(ds.length * 0.4)] : 0.07;
    // the tube (the shorts' leg) runs down the thigh's axis to a hem 3 cm below the stump's top,
    // a little wider than the stump so its ragged edge stays inside
    const tTop = (A[1] - (top - 0.03)) / Math.max(1e-6, A[1] - K[1]);
    return { s, a: A, b: lerp(A, K, Math.min(0.9, Math.max(0.2, tTop))), r: r * 1.07, top };
  });
  // the hips: as wide as her body at the waist (the skin just above the sash), a little inside it
  const wxs: number[] = [], wzs: number[] = [];
  let wx = 0, wzF = 0, wzB = 0, waistBottom = 1e9;
  for (let i = 0; i < NV; i++) {
    if (!body(i)) continue;
    const b = bones[skinI[i * 4]].name;
    if ((b !== "pelvis" && b !== "spine01" && b !== "spine02") || LAB[i] !== L.skin) continue;
    const p = rp(i);
    if (p[1] < pel[1] - 0.04 || p[1] > pel[1] + 0.14) continue;
    waistBottom = Math.min(waistBottom, p[1]);
    wxs.push(Math.abs(p[0] - pel[0])); wzs.push(p[2] - pel[2]);
  }
  wxs.sort((a, b) => a - b); wzs.sort((a, b) => a - b);
  if (process.env.UNDER_DEBUG) {
    const pts: string[] = [];
    for (let i = 0; i < NV; i++) { if (!body(i)) continue; const b = bones[skinI[i * 4]].name; if ((b !== "pelvis" && b !== "spine01" && b !== "spine02") || LAB[i] !== L.skin) continue; const p = rp(i); if (p[1] < pel[1] - 0.04 || p[1] > pel[1] + 0.14) continue; if (p[2] - pel[2] < -0.12) pts.push(`${b} ${p.map((x) => x.toFixed(2)).join(",")}`); }
    console.log("far back skin:", pts.length, pts.slice(0, 12).join(" | "));
    for (const s2 of ["l", "r"]) console.log(`thigh_${s2} at`, NP[`thigh_${s2}`].map((x) => x.toFixed(3)).join(","), "calf", NP[`calf_${s2}`].map((x) => x.toFixed(3)).join(","));
  }
  // (percentiles: a stray bit of skin must not set her width)
  if (wxs.length) { wx = wxs[Math.floor(wxs.length * 0.95)]; wzF = wzs[Math.floor(wzs.length * 0.97)]; wzB = -wzs[Math.floor(wzs.length * 0.03)]; }
  // the hips: round the two hip joints, as wide as them plus a thigh, as deep as her waist, set a
  // little behind them (the seat); cut open 3 cm above where her waist's skin begins
  // (her pelvis joint sits near her belly: the front of the hips is kept 1.2 cm inside the skin of
  // her waist, and the seat goes back from there)
  const hipC = lerp(legs[0].a, legs[1].a, 0.5), thighR = (legs[0].r + legs[1].r) / 2;
  const rz = 0.095, front = pel[2] + wzF - 0.012;
  const spec = {
    pelvis: [hipC[0], hipC[1] - 0.005, front - rz] as V,
    radii: [Math.abs(legs[0].a[0] - legs[1].a[0]) / 2 + thighR * 1.05, 0.12, rz] as V,
    // the tubes start at the hip joints set back under the seat, so the groin stays inside too
    legs: legs.map((l) => ({ a: [l.a[0], l.a[1] - 0.02, Math.min(l.a[2], front - l.r) ] as V, b: l.b, r: l.r })),
    topY: Math.min(waistBottom + 0.03, hipC[1] + 0.08),
    blend: 0.07,
  };
  void wx; void wzB;
  console.log(`under: waist ±${(wx * 100).toFixed(1)} cm, front ${(wzF * 100).toFixed(1)} back ${(wzB * 100).toFixed(1)} from y ${waistBottom.toFixed(3)}; stumps ${legs.map((l) => `${l.s} top ${l.top.toFixed(3)} r ${(l.r * 100).toFixed(1)} cm`).join(", ")}; pelvis at ${pel.map((x) => x.toFixed(3)).join(",")}`);
  const cell = Number(process.env.UNDER_CELL ?? ({ full: 0.005, hero: 0.008, lod0: 0.016, lod1: 0.028 } as Record<string, number>)[LOD] ?? 0.01);
  const U = underbody(spec, cell);
  const nu = U.P.length / 3;
  // tucked in: wherever it would show through her waist, the sash or a flap lying close, it goes
  // just under that surface (the move smoothed over its neighbours so it stays one soft surface)
  if (process.env.TUCK === "1") {
    const fs: number[] = [];
    for (let t = 0; t < keptIdx.length; t += 3) if (!isHair[keptIdx[t]] && !isHair[keptIdx[t + 1]] && !isHair[keptIdx[t + 2]]) fs.push(keptIdx[t], keptIdx[t + 1], keptIdx[t + 2]);
    const FI = Uint32Array.from(fs), bvh = bvhOf(posed.slice(0, NV * 3), FI);
    const hit = { point: new Vector3(), distance: 0, faceIndex: 0 }, v = new Vector3();
    const D = new Float32Array(nu * 3), hasD = new Uint8Array(nu);
    const tri = (f: number) => [FI[f * 3], FI[f * 3 + 1], FI[f * 3 + 2]];
    let tucked = 0;
    for (let i = 0; i < nu; i++) {
      v.set(U.P[i * 3], U.P[i * 3 + 1], U.P[i * 3 + 2]);
      if (!bvh.closestPointToPoint(v, hit as never, 0, 0.06)) continue;
      const [a, b, c] = tri(hit.faceIndex);
      const e1 = sub(rpAt(b), rpAt(a)), e2 = sub(rpAt(c), rpAt(a)), nn = nrm(cross(e1, e2));
      const out = dot(sub([v.x, v.y, v.z], [hit.point.x, hit.point.y, hit.point.z]), nn);
      if (out < -0.004) continue;
      D.set(mul(nn, -(out + 0.007)), i * 3); hasD[i] = 1; tucked++;
    }
    // smooth the move over the shorts (never weakening where it was needed)
    const unb: number[][] = Array.from({ length: nu }, () => []);
    for (let t = 0; t < U.I.length; t += 3) for (let k = 0; k < 3; k++) { unb[U.I[t + k]].push(U.I[t + (k + 1) % 3]); unb[U.I[t + (k + 1) % 3]].push(U.I[t + k]); }
    for (let it = 0; it < 10; it++) {
      const E = D.slice();
      for (let i = 0; i < nu; i++) {
        if (!unb[i].length) continue;
        const m = [0, 0, 0];
        for (const j of unb[i]) for (let k = 0; k < 3; k++) m[k] += D[j * 3 + k] / unb[i].length;
        if (!hasD[i] || Math.hypot(m[0], m[1], m[2]) > Math.hypot(D[i * 3], D[i * 3 + 1], D[i * 3 + 2])) E.set(m, i * 3);
      }
      D.set(E);
    }
    for (let i = 0; i < nu * 3; i++) U.P[i] += D[i];
    console.log(`under: ${tucked} of ${nu} tucked under the surface over them`);
  }
  // weights: a thigh carries its tube from a third of the way down, the pelvis the rest
  const uI = new Uint16Array(nu * 4), uW = new Float32Array(nu * 4), uA = new Float32Array(nu * 3);
  const pelB = BI.pelvis;
  for (let i = 0; i < nu; i++) {
    const p: V = [U.P[i * 3], U.P[i * 3 + 1], U.P[i * 3 + 2]];
    const near = legs.map((l) => segDist(p, NP[`thigh_${l.s}`], NP[`calf_${l.s}`]));
    const k = near[0][0] < near[1][0] ? 0 : 1, t = near[k][1];
    // into the leg the further along its thigh; at the crotch, between the legs, the pelvis's
    const side = Math.min(1, Math.abs(near[0][0] - near[1][0]) / 0.04);
    const u = Math.min(1, Math.max(0, (t - 0.04) / 0.3)), w = u * u * (3 - 2 * u) * (0.35 + 0.65 * side);
    const tb = BI[`thigh_${legs[k].s}`];
    uI.set([tb, pelB, 0, 0], i * 4); uW.set([w, 1 - w, 0, 0], i * 4);
    // back to the sculpted pose by the same bones
    const back = (b: number): V => add(bones[b].pos, mv(mT(R[bones[b].name]), mul(sub(p, NP[bones[b].name]), 1 / SCALE)));
    const q = add(mul(back(tb), w), mul(back(pelB), 1 - w));
    uA.set(q, i * 3);
  }
  const n2 = NV + nu;
  const grow = <T extends Float32Array | Uint8Array | Uint16Array>(a: T, per: number, extra: ArrayLike<number>, C: new (n: number) => T): T => { const b = new C(n2 * per); b.set(a); b.set(extra, NV * per); return b; };
  P = grow(P, 3, uA, Float32Array);
  posed = grow(posed, 3, U.P, Float32Array);
  skinI = grow(skinI, 4, uI, Uint16Array);
  skinW = grow(skinW, 4, uW, Float32Array);
  isHair = grow(isHair, 1, new Uint8Array(nu), Uint8Array);
  isCloth = grow(isCloth, 1, new Uint8Array(nu), Uint8Array);
  tornMark = grow(tornMark, 1, new Uint8Array(nu), Uint8Array);
  LAB = grow(LAB, 1, new Uint8Array(nu).fill(SEG.labels.length), Uint8Array);
  keptIdx = Uint32Array.from([...keptIdx, ...Array.from(U.I, (v) => v + NV)]);
  NV = n2;
  console.log(`under: ${nu} verts, ${U.I.length / 3} tris at ${(cell * 1000).toFixed(0)} mm (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

// ── Paint: each vertex's material is the sculpt's part (archer-parts.json labels, in order) ───────
const MAT = Uint8Array.from({ length: NV }, (_, i) => (LAB[i] === 255 ? 0 : LAB[i]));
console.log("paint:", SEG.labels.map((n, m) => `${n} ${MAT.reduce((a, x) => a + (x === m ? 1 : 0), 0)}`).join(", "));
writeRig(`dev/operator/out/archer-rig-${LOD}.json`, {
  lod: LOD,
  head: NP.head,
  bones: bones.map((b) => ({ name: b.name, parent: b.parent, kind: b.kind, deform: b.deform, rest: NP[b.name].map((x) => +x.toFixed(5)), archer: b.pos.map((x) => +x.toFixed(5)) })),
}, { rest: posed, archer: P, index: keptIdx, skinIndex: skinI, skinWeight: skinW, mat: MAT, hair: isHair, cloth: isCloth, mark: tornMark });
let top = 0;
for (let i = 0; i < NV; i++) top = Math.max(top, posed[i * 3 + 1]);
console.log(`rest height ${top.toFixed(3)} m → dev/operator/out/archer-rig-${LOD}.json`);
