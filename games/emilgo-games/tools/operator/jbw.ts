// Dev only: the owner's rigged "Jungle Beaded Warrior", upgraded — her body rig and walk clips stay
// exactly as the auto-rigger made them; on top of that, ~110 "bones" of dynamics (earrings, armband
// beads, the waist drape, the sash tie, necklaces, breasts) as ADDITIVE
// corrections after skinning. At rest every correction is the identity, so with dynamics off (or still)
// she is the original rig, vertex for vertex.
//   tsx tools/operator/jbw.ts   → dev/operator/out/jbw-rig.glb
//
// What goes in the file:
//   - the source skeleton, skin (one) and clips, untouched;
//   - her seven pieces as one welded primitive; weights fixed only where the rigger got accessories
//     wrong (spear → hand_r, earrings → head, arm/foot bones off the lower-body cloth);
//   - her sculpt AS SENT (the owner, 1 Dec evening: "restore the body … leave the bones"): only the rig's
//     faults fixed (tools/operator/jbw-edit.ts fixJbw). DESIGN=1 bakes the earlier 1 Dec edits instead
//     (shaved head, lap-length skirt, wrist wraps, the woven dread), kept for comparing;
//   - _PART (u8): her part (tools/operator/jbw-seg.ts) — for paint;
//   - _DYNIDX (u16 ×4) / _DYNW (u8 norm ×4): the particles whose link moves this vertex, and how much;
//   - root extras `jbw`: the particles (rest point, parent, host joints/weights from the rigger's own
//     weights so a particle's goal is exactly where the rig would carry it), chains and their feel,
//     body capsules, sockets, and the original inverse bind matrices (for computing goals).
// Particle frame: the file's own (mesh-local, ground at y −0.95).
import { readFileSync, writeFileSync } from "node:fs";
import { NodeIO, type Document } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { prune, quantize, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { GROUND, JBW_SRC, pieces } from "./jbw-load";
import { editJbw, fixJbw } from "./jbw-edit";
import { addHair } from "./jbw-hair";
import { writeGameBody } from "./jbw-game";
import { jbwWelded } from "./jbw-seg";

const OUT = "dev/operator/out/jbw-rig.glb";
const welded = await jbwWelded(); // P: welded, ground frame
const { m, keep } = welded;
let { P, I } = welded;
let NV = P.length / 3;
let skull = { c: [0, 1.751, 0.07], r: [0.093, 0.11, 0.102] };
const segLab = JSON.parse(readFileSync("dev/operator/out/jbw-seg-lab.json", "utf8")) as { labels: string[]; lab: string };
const labels = segLab.labels;
let lab = new Uint8Array(Buffer.from(segLab.lab, "base64"));
if (lab.length !== NV) throw new Error("jbw-seg-lab.json is stale: run tools/operator/jbw-seg.ts");
const L = (n: string) => { const i = labels.indexOf(n); if (i < 0) throw new Error(n); return i; };
const jIdx = (n: string) => { const i = m.joints.indexOf(n); if (i < 0) throw new Error(n); return i; };
const X = (i: number) => P[i * 3], Y = (i: number) => P[i * 3 + 1], Z = (i: number) => P[i * 3 + 2];

// ---- the rigger's attributes on the welded vertices
let N = new Float32Array(NV * 3), J = new Uint16Array(NV * 4), W = new Float32Array(NV * 4);
keep.forEach((o, k) => { N.set(m.N.subarray(o * 3, o * 3 + 3), k * 3); J.set(m.J.subarray(o * 4, o * 4 + 4), k * 4); W.set(m.W.subarray(o * 4, o * 4 + 4), k * 4); });

// ---- weight fixes, accessories only
{
  const hand = jIdx("hand_r"), head = jIdx("head");
  const arm = new Set(m.joints.map((n, i) => (/clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb/.test(n) ? i : -1)).filter((i) => i >= 0));
  const foot = new Set(m.joints.map((n, i) => (/foot|ball/.test(n) ? i : -1)).filter((i) => i >= 0));
  const spear = new Set([L("shaft"), L("blade")]), ear = L("earring");
  const lower = new Set(["drape", "trousers", "legwrap", "tail", "tie", "sash", "strap", "beltbead"].map(L));
  let ns = 0, ne = 0, nl = 0;
  for (let i = 0; i < NV; i++) {
    const set1 = (j: number) => { J.set([j, 0, 0, 0], i * 4); W.set([1, 0, 0, 0], i * 4); };
    if (spear.has(lab[i])) { set1(hand); ns++; continue; }
    if (lab[i] === ear) { set1(head); ne++; continue; }
    if (!lower.has(lab[i])) continue;
    let s = 0, cut = false;
    const w = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const j = J[i * 4 + k], x = W[i * 4 + k];
      if (x > 0 && (arm.has(j) || (foot.has(j) && Y(i) > 0.25))) { cut = true; continue; }
      w[k] = x; s += x;
    }
    if (!cut || s < 1e-4) continue;
    for (let k = 0; k < 4; k++) W[i * 4 + k] = w[k] / s;
    nl++;
  }
  console.log(`weights: spear ${ns} → hand_r, earrings ${ne} → head, lower cloth ${nl} cleaned of arm/foot bones`);
}
// ---- the rigger's two cloth faults (owner OK'd 30 Nov), fixed on the cloth only:
//  1. the drape's back split down the middle: its left half rode thigh_l and its right half thigh_r
//     with a hard seam. Now the leg share crosses the middle smoothly (all on the thighs, none on calf/foot).
//  2. the harem trousers' low crotch had a hard left-leg/right-leg seam down the middle, so in a stride it
//     stretched into a flat sheet between the knees. Near the middle it now hangs from the pelvis.
{
  const pelvis = jIdx("pelvis"), thl = jIdx("thigh_l"), thr = jIdx("thigh_r"), cx = -0.004;
  const legSide = m.joints.map((n) => (/thigh|calf|foot|ball/.test(n) ? (n.endsWith("_l") ? 1 : n.endsWith("_r") ? -1 : 0) : 0));
  const smoothX = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const drapeLike = new Set([L("drape"), L("strap"), L("tie")]), trousers = L("trousers");
  const put = (i: number, map: Map<number, number>) => {
    const top = [...map].filter(([, w]) => w > 1e-5).sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, [, w]) => a + w, 0);
    for (let k = 0; k < 4; k++) { J[i * 4 + k] = top[k]?.[0] ?? 0; W[i * 4 + k] = top[k] ? top[k][1] / s : 0; }
  };
  let nd = 0, nc = 0;
  for (let i = 0; i < NV; i++) {
    const isDrape = drapeLike.has(lab[i]), isCrotch = lab[i] === trousers && Y(i) < 0.7 && Math.abs(X(i) - cx) < 0.12;
    if (!isDrape && !isCrotch) continue;
    let a = 0, b = 0;
    const rest = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
      const j = J[i * 4 + k], w = W[i * 4 + k];
      if (w <= 0) continue;
      if (legSide[j] > 0) a += w; else if (legSide[j] < 0) b += w; else rest.set(j, (rest.get(j) ?? 0) + w);
    }
    const T = a + b;
    if (T < 1e-3) continue;
    if (isDrape) {
      // (1 Dec, for the game's long strides and crouches: half of the legs' share hangs from the hips)
      const s = smoothX(-0.1, 0.1, X(i) - cx);
      rest.set(pelvis, (rest.get(pelvis) ?? 0) + T * 0.5);
      rest.set(thl, (rest.get(thl) ?? 0) + T * 0.5 * s);
      rest.set(thr, (rest.get(thr) ?? 0) + T * 0.5 * (1 - s));
      put(i, rest); nd++;
    } else {
      // a hard left/right seam ran down the middle: near it the cloth now hangs from the pelvis,
      // and the legs' share crosses the middle smoothly
      const d = Math.abs(X(i) - cx), f = 1 - smoothX(0.02, 0.1, d), sx = smoothX(-0.1, 0.1, X(i) - cx);
      rest.set(pelvis, (rest.get(pelvis) ?? 0) + T * f);
      rest.set(thl, (rest.get(thl) ?? 0) + T * (1 - f) * sx);
      rest.set(thr, (rest.get(thr) ?? 0) + T * (1 - f) * (1 - sx));
      put(i, rest); nc++;
    }
  }
  console.log(`cloth faults: drape ${nd} smoothed across the middle, crotch ${nc} hung from the pelvis`);
}

// ---- her sculpt as sent, the rig's faults fixed (DESIGN=1: the earlier 1 Dec edits, tools/operator/jbw-edit.ts)
{
  const src = await new NodeIO().read(JBW_SRC);
  const ibm0 = Array.from(src.getRoot().listSkins()[0].getInverseBindMatrices()!.getArray()!);
  const o = { labels, joints: m.joints, ibm: ibm0 } as Parameters<typeof editJbw>[1];
  if (process.env.DESIGN) {
    ({ P, N, J, W, lab, I } = editJbw({ P, N, J, W, lab, I }, o));
    // the woven dread and its cuff (tools/operator/jbw-hair.ts)
    ({ P, N, J, W, lab, I } = await addHair({ P, N, J, W, lab, I }, labels, m.joints.indexOf("head"), o.skull!));
    skull = o.skull!;
  } else ({ P, N, J, W, lab, I } = fixJbw({ P, N, J, W, lab, I }, o));
  NV = P.length / 3;
}

// ---- particles and chains
interface Feel { stiff: number; damp: number; hang: number; collide: number; max: number } // max: the most a link may swing off its goal, degrees
const part = { rest: [] as number[], parent: [] as number[], hostJ: [] as number[], hostW: [] as number[], chain: [] as number[] };
const chains: { name: string; first: number; count: number; feel: Feel }[] = [];
// per-vertex dynamic weights: up to 8 (particle, weight) gathered, the 4 biggest kept
const CP = new Int32Array(NV * 8).fill(-1), CW = new Float32Array(NV * 8);
const contrib = (v: number, p: number, w: number) => {
  if (w <= 1e-4) return;
  let free = -1;
  for (let k = 0; k < 8; k++) { if (CP[v * 8 + k] === p) { CW[v * 8 + k] += w; return; } if (free < 0 && CP[v * 8 + k] < 0) free = k; }
  if (free < 0) { let mk = 0; for (let k = 1; k < 8; k++) if (CW[v * 8 + k] < CW[v * 8 + mk]) mk = k; if (CW[v * 8 + mk] >= w) return; free = mk; }
  CP[v * 8 + free] = p; CW[v * 8 + free] = w;
};
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const addParticle = (p: number[], parent: number, host: number, chain: number) => {
  part.rest.push(p[0], p[1] + GROUND, p[2]); part.parent.push(parent); part.chain.push(chain);
  for (let k = 0; k < 4; k++) { part.hostJ.push(J[host * 4 + k]); part.hostW.push(W[host * 4 + k]); }
  return part.rest.length / 3 - 1;
};
const nearestOf = (sel: number[], p: number[]) => {
  let b = sel[0], bd = Infinity;
  for (const v of sel) { const d = (X(v) - p[0]) ** 2 + (Y(v) - p[1]) ** 2 + (Z(v) - p[2]) ** 2; if (d < bd) { bd = d; b = v; } }
  return b;
};
/** A chain hanging down through a set of vertices: particles at the centroids of n+1 height bands, the
 *  vertices moved by the link they sit along (blended across joints), faded in over `fade` metres
 *  below the top. `scale(v)` multiplies a vertex's weight (to blend neighbouring chains). */
function vchain(name: string, sel: number[], n: number, feel: Feel, fade: number, bind = sel, scale = (_v: number) => 1) {
  if (sel.length < 20) { console.log(`chain ${name}: too few vertices (${sel.length}), skipped`); return; }
  let y0 = Infinity, y1 = -Infinity;
  for (const v of sel) { y0 = Math.min(y0, Y(v)); y1 = Math.max(y1, Y(v)); }
  const H = y1 - y0, step = H / n, ci = chains.length, first = part.rest.length / 3;
  let parent = -1;
  for (let i = 0; i <= n; i++) {
    const lv = y1 - step * i, band = i === 0 ? [y1 - step * 0.25, y1] : i === n ? [y0, y0 + step * 0.25] : [lv - step * 0.3, lv + step * 0.3];
    const c = [0, 0, 0]; let k = 0;
    for (const v of sel) if (Y(v) >= band[0] && Y(v) <= band[1]) { c[0] += X(v); c[1] += Y(v); c[2] += Z(v); k++; }
    const pt = k ? [c[0] / k, lv, c[2] / k] : [X(nearestOf(sel, [0, lv, 0])), lv, Z(nearestOf(sel, [0, lv, 0]))];
    parent = addParticle(pt, parent, nearestOf(sel, pt), ci);
  }
  chains.push({ name, first, count: n + 1, feel });
  for (const v of bind) {
    const t = Math.min(n - 1e-4, Math.max(0, (y1 - Y(v)) / step)), k = Math.floor(t), f = t - k;
    const w = smooth(0, fade, y1 - Y(v)) * scale(v);
    if (w <= 0) continue;
    const link = (j: number) => first + j + 1; // a link is named by its lower particle
    if (f < 0.25 && k > 0) { const a = 0.5 * (1 - f / 0.25); contrib(v, link(k - 1), w * a); contrib(v, link(k), w * (1 - a)); }
    else if (f > 0.75 && k < n - 1) { const a = 0.5 * ((f - 0.75) / 0.25); contrib(v, link(k + 1), w * a); contrib(v, link(k), w * (1 - a)); }
    else contrib(v, link(k), w);
  }
}
const ofLabel = (name: string, f: (v: number) => boolean = () => true) => { const li = L(name), out: number[] = []; for (let v = 0; v < NV; v++) if (lab[v] === li && f(v)) out.push(v); return out; };

// locs: the hanging part (below the crown knot) in ~8 strands, by k-means across the floor plan
{
  const sel = ofLabel("locs", (v) => Y(v) < 1.8), K = 8;
  if (sel.length > 300) {
    const cen: number[][] = [[X(sel[0]), Z(sel[0])]];
    while (cen.length < K) { // farthest point seeding
      let b = sel[0], bd = -1;
      for (const v of sel) { const d = Math.min(...cen.map((c) => (X(v) - c[0]) ** 2 + (Z(v) - c[1]) ** 2)); if (d > bd) { bd = d; b = v; } }
      cen.push([X(b), Z(b)]);
    }
    const asg = new Uint8Array(sel.length);
    for (let it = 0; it < 15; it++) {
      sel.forEach((v, i) => { let b = 0, bd = Infinity; cen.forEach((c, k) => { const d = (X(v) - c[0]) ** 2 + (Z(v) - c[1]) ** 2; if (d < bd) { bd = d; b = k; } }); asg[i] = b; });
      const acc = cen.map(() => [0, 0, 0]);
      sel.forEach((v, i) => { acc[asg[i]][0] += X(v); acc[asg[i]][1] += Z(v); acc[asg[i]][2]++; });
      acc.forEach((a, k) => { if (a[2]) cen[k] = [a[0] / a[2], a[1] / a[2]]; });
    }
    for (let k = 0; k < K; k++) {
      const s = sel.filter((_, i) => asg[i] === k);
      if (s.length < 300) continue;
      vchain(`locs${k}`, s, 5, { stiff: 0.1, damp: 0.08, hang: 0.35, collide: 1, max: 70 }, 0.05);
    }
  }
}
// the dread (DESIGN=1): where it hangs off the back of her head, a chain that swings and lies against her back
if (labels.includes("dread")) vchain("dread", ofLabel("dread", (v) => Y(v) < 1.7), 5, { stiff: 0.07, damp: 0.07, hang: 0.55, collide: 1, max: 60 }, 0.06);
// earrings: two pendulums, hung from the lobe
for (const side of [-1, 1]) vchain(`earring_${side < 0 ? "r" : "l"}`, ofLabel("earring", (v) => X(v) * side > 0), 2, { stiff: 0.12, damp: 0.08, hang: 0.5, collide: 0, max: 35 }, 0.008);
// armband beads: each loose piece, a pendulum from its top
{
  const { comp, size } = pieces(NV, I);
  const bead = L("armbead"), by = new Map<number, number[]>();
  for (let v = 0; v < NV; v++) if (lab[v] === bead) { const a = by.get(comp[v]) ?? []; a.push(v); by.set(comp[v], a); }
  let k = 0;
  for (const [c, s] of by) if ((size.get(c) ?? 0) > 150) vchain(`bead${k++}`, s, 1, { stiff: 0.08, damp: 0.05, hang: 0.7, collide: 0, max: 50 }, 0.004);
}
// waist drape: 12 chains round the waist, each vertex blended between the two nearest by angle
{
  const sel = ofLabel("drape"), S = 12, cx = -0.004, cz = 0.067;
  const ang = (v: number) => { const a = Math.atan2(Z(v) - cz, X(v) - cx) / (2 * Math.PI) * S; return (a + S) % S; };
  for (let s = 0; s < S; s++) {
    const own = sel.filter((v) => { const d = Math.abs(((ang(v) - s + S * 1.5) % S) - S / 2); return d <= 0.5; });
    const bind = sel.filter((v) => { const d = Math.abs(((ang(v) - s + S * 1.5) % S) - S / 2); return d < 1; });
    vchain(`drape${s}`, own, 4, { stiff: 0.32, damp: 0.14, hang: 0.2, collide: 1, max: 25 }, 0.1, bind, (v) => 1 - Math.abs(((ang(v) - s + S * 1.5) % S) - S / 2));
  }
}
// the sash tie at the front (the back tassel's cord is fused into the trousers: it stays on the rig)
vchain("tie", ofLabel("tie"), 4, { stiff: 0.14, damp: 0.06, hang: 0.5, collide: 1, max: 45 }, 0.05);
// necklaces: the strands and pendants on her chest, five stiff chains across, from under the collar
for (let s = 0; s < 5; s++) {
  const xa = -0.1 + s * 0.05;
  vchain(`necklace${s}`, ofLabel("necklace", (v) => Y(v) < 1.5 && X(v) >= xa && X(v) < xa + 0.05 && Z(v) > 0.05), 3, { stiff: 0.35, damp: 0.15, hang: 0.2, collide: 0, max: 20 }, 0.04);
}
// breasts: one soft link each, pivoting behind the chest wall
{
  const chest = [L("skin"), L("top"), L("necklace")];
  for (const side of [-1, 1]) {
    let tip = -1;
    for (let v = 0; v < NV; v++) if ((lab[v] === L("skin") || lab[v] === L("top")) && X(v) * side > 0.05 && X(v) * side < 0.11 && Y(v) > 1.33 && Y(v) < 1.46 && (tip < 0 || Z(v) > Z(tip))) tip = v;
    const tp = [X(tip), Y(tip), Z(tip)], anchor = [tp[0], tp[1], tp[2] - 0.11], ci = chains.length;
    const a = addParticle(anchor, -1, tip, ci), b = addParticle(tp, a, tip, ci);
    chains.push({ name: `breast_${side < 0 ? "r" : "l"}`, first: a, count: 2, feel: { stiff: 0.22, damp: 0.12, hang: 0, collide: 0, max: 8 } });
    for (let v = 0; v < NV; v++) {
      if (!chest.includes(lab[v])) continue;
      const d = Math.hypot(X(v) - tp[0], (Y(v) - tp[1]) * 1.2, (Z(v) - tp[2]) * 0.6);
      if (d < 0.08 && Z(v) > tp[2] - 0.09) contrib(v, b, 0.7 * smooth(0.08, 0.02, d));
    }
    console.log(`breast ${side}: tip ${tp.map((x) => x.toFixed(3))}`);
  }
}

// per-vertex top 4
const DI = new Uint16Array(NV * 4), DW = new Uint8Array(NV * 4);
let nDyn = 0;
for (let v = 0; v < NV; v++) {
  const ks = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => CP[v * 8 + k] >= 0).sort((a, b) => CW[v * 8 + b] - CW[v * 8 + a]).slice(0, 4);
  if (!ks.length) continue;
  let s = ks.reduce((a, k) => a + CW[v * 8 + k], 0);
  const sc = s > 1 ? 1 / s : 1;
  ks.forEach((k, i) => { DI[v * 4 + i] = CP[v * 8 + k]; DW[v * 4 + i] = Math.round(Math.min(1, CW[v * 8 + k] * sc) * 255); });
  s = 0; nDyn++;
}
const NP = part.rest.length / 3;
console.log(`chains ${chains.length}, particles ${NP}, links ${NP - chains.length}, dynamic vertices ${nDyn} of ${NV}`);
console.log(chains.map((c) => `${c.name}:${c.count - 1}`).join(" "));

// sockets: where a weapon sits, on the joint that carries it
const shaft = ofLabel("shaft", (v) => Y(v) > 0.82 && Y(v) < 0.9);
const grip = [0, 1, 2].map((k) => shaft.reduce((a, v) => a + P[v * 3 + k], 0) / shaft.length);
let backZ = 0;
for (let v = 0; v < NV; v++) if (Math.abs(X(v)) < 0.03 && Math.abs(Y(v) - 1.3) < 0.02) backZ = Math.min(backZ, Z(v));
const sockets = [
  { name: "weapon_r", joint: "hand_r", at: [grip[0], grip[1] + GROUND, grip[2]] },
  { name: "weapon_l", joint: "hand_l", at: [-grip[0], grip[1] + GROUND, grip[2]] },
  { name: "back", joint: "spine_03", at: [0, 1.3 + GROUND, backZ - 0.03] },
];
const capsules: [string, string, number][] = [
  ["thigh_l", "calf_l", 0.085], ["calf_l", "foot_l", 0.06], ["thigh_r", "calf_r", 0.085], ["calf_r", "foot_r", 0.06],
  ["pelvis", "spine_01", 0.13], ["spine_02", "spine_03", 0.12], ["neck_01", "head", 0.06], ["head", "head_leaf", 0.09],
];

// ---- the file: the source with its seven pieces replaced by one
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]);
const doc: Document = await io.read(JBW_SRC);
const root = doc.getRoot();
const meshNodes = root.listNodes().filter((n) => n.getMesh());
const host = meshNodes[0], skin = host.getSkin()!, mat = host.getMesh()!.listPrimitives()[0].getMaterial();
const ibm = Array.from(skin.getInverseBindMatrices()!.getArray()!);
for (const n of meshNodes.slice(1)) { n.getMesh()!.dispose(); n.dispose(); }
const buf = root.listBuffers()[0];
const acc = (type: "SCALAR" | "VEC3" | "VEC4", a: Float32Array | Uint8Array | Uint16Array | Uint32Array, norm = false) =>
  doc.createAccessor().setType(type).setArray(a).setNormalized(norm).setBuffer(buf);
const Pf = P.slice(); for (let v = 0; v < NV; v++) Pf[v * 3 + 1] += GROUND;
const J8 = new Uint8Array(J), W8 = new Uint8Array(NV * 4);
for (let v = 0; v < NV; v++) { // u8 weights that sum to exactly 255
  const q = [0, 1, 2, 3].map((k) => Math.round(W[v * 4 + k] * 255)), d = 255 - q.reduce((a, b) => a + b, 0);
  q[q.indexOf(Math.max(...q))] += d; W8.set(q, v * 4);
}
const prim = doc.createPrimitive().setMaterial(mat).setIndices(acc("SCALAR", I))
  .setAttribute("POSITION", acc("VEC3", Pf)).setAttribute("NORMAL", acc("VEC3", N))
  .setAttribute("JOINTS_0", acc("VEC4", J8)).setAttribute("WEIGHTS_0", acc("VEC4", W8, true))
  .setAttribute("_PART", acc("SCALAR", lab.slice())).setAttribute("_DYNIDX", acc("VEC4", DI)).setAttribute("_DYNW", acc("VEC4", DW, true));
const old = host.getMesh()!;
host.setMesh(doc.createMesh("warrior").addPrimitive(prim));
old.dispose();
// the game's scale (tools/operator/jbw-game.ts: her height, without the hair, to 1.69 m): the kit's items are in it
let topY = 0;
{ const hairL = new Set(["dread", "cuff", "locs"].map((n) => labels.indexOf(n))); for (let v = 0; v < NV; v++) if (!hairL.has(lab[v])) topY = Math.max(topY, P[v * 3 + 1]); }
root.setExtras({
  jbw: {
    gameScale: +(1.69 / topY).toFixed(6),
    ground: -GROUND, labels, joints: m.joints, ibm: ibm.map((x) => +x.toFixed(6)), capsules, sockets,
    chains, particles: { rest: part.rest.map((x) => +x.toFixed(5)), parent: part.parent, hostJ: part.hostJ, hostW: part.hostW.map((x) => +x.toFixed(4)), chain: part.chain },
  },
});
await MeshoptEncoder.ready;
await doc.transform(
  prune({ keepLeaves: true, keepAttributes: true }),
  reorder({ encoder: MeshoptEncoder, target: "size" }),
  quantize({ pattern: /^(POSITION|NORMAL)$/, quantizePosition: 14, quantizeNormal: 10 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const bin = await io.registerDependencies({ "meshopt.encoder": MeshoptEncoder }).writeBinary(doc);
writeFileSync(OUT, bin);
console.log(`${OUT}: ${(bin.byteLength / 1e6).toFixed(2)} MB, ${root.listAnimations().map((a) => a.getName()).join(", ")}`);

// ---- the game's operator body (src/world/human/op/jbw*.bin): her, on the game's own skeleton
await writeGameBody({ P, N, J, W, lab, I, DI, DW, labels, joints: m.joints, ibm, particles: part, chains, capsules, sockets, skull });
