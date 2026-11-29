// The archer's skeleton, fitted to the sculpt in its archer pose (ground frame, metres; +z the
// camera side, +x her left / the bow side). Rough guesses read off the orthographic sheets
// (dev/operator/fit.html), then each limb joint is pulled to the centre of the tube round it:
// rays cast in the plane across the limb, the nearest hits (the limb, not the cloth outside it)
// averaged, a few rounds.   tsx tools/operator/rigfit.ts  → dev/operator/rig/joints.json
import { readFileSync, writeFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Ray, Raycaster, Vector3 } from "three";
import { MeshBVH, acceleratedRaycast } from "three-mesh-bvh";

Mesh.prototype.raycast = acceleratedRaycast;
export type V = [number, number, number];

export function loadMesh(file = "dev/operator/out/archer-hero.json"): Mesh {
  const j = JSON.parse(readFileSync(file, "utf8"));
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(Uint8Array.from(Buffer.from(j.pos, "base64")).buffer), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(Uint8Array.from(Buffer.from(j.idx, "base64")).buffer), 1));
  (g as unknown as { boundsTree: MeshBVH }).boundsTree = new MeshBVH(g);
  return new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
}

// ── Guesses (archer pose). [position, the next joint along the limb (for the plane), refine?] ──
export const GUESS: Record<string, V> = {
  pelvis: [0.0, 0.9, -0.05],
  spine01: [0.0, 1.0, -0.07],
  spine02: [-0.01, 1.08, -0.08],
  spine03: [-0.02, 1.16, -0.09],
  chest: [-0.03, 1.24, -0.1],
  neck01: [-0.06, 1.36, -0.06],
  neck02: [-0.075, 1.41, -0.04],
  head: [-0.085, 1.46, -0.02],
  headTop: [-0.09, 1.68, -0.03],
  clavicle_l: [0.0, 1.33, -0.07],
  upperarm_l: [0.12, 1.27, 0.0],
  lowerarm_l: [0.25, 1.08, 0.2],
  hand_l: [0.39, 0.98, 0.49],
  handTip_l: [0.44, 0.93, 0.62],
  clavicle_r: [-0.06, 1.34, -0.12],
  upperarm_r: [-0.17, 1.31, -0.2],
  lowerarm_r: [-0.46, 1.335, -0.255],
  hand_r: [-0.31, 1.28, -0.1],
  handTip_r: [-0.22, 1.25, -0.01],
  thigh_l: [0.08, 0.86, -0.03],
  calf_l: [0.185, 0.5, 0.115],
  foot_l: [0.3, 0.12, 0.15],
  ball_l: [0.33, 0.035, 0.25],
  toe_l: [0.335, 0.03, 0.32],
  thigh_r: [-0.08, 0.86, -0.07],
  calf_r: [-0.15, 0.49, -0.345],
  foot_r: [-0.21, 0.13, -0.59],
  ball_r: [-0.26, 0.03, -0.52],
  toe_r: [-0.27, 0.02, -0.47],
};
export const CHAINS: string[][] = [
  ["pelvis", "spine01", "spine02", "spine03", "chest", "neck01", "neck02", "head", "headTop"],
  ["clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "handTip_l"],
  ["clavicle_r", "upperarm_r", "lowerarm_r", "hand_r", "handTip_r"],
  ["thigh_l", "calf_l", "foot_l", "ball_l", "toe_l"],
  ["thigh_r", "calf_r", "foot_r", "ball_r", "toe_r"],
];
const REFINE = new Set(["lowerarm_l", "hand_l", "lowerarm_r", "hand_r", "foot_l", "foot_r"]);

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const nrm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Pull p to the centre of the tube around it, in the plane across `axis`. */
export function centre(mesh: Mesh, p: V, axis: V, rounds = 6, rays = 24, maxR = 0.25): { p: V; r: number } {
  const rc = new Raycaster();
  rc.firstHitOnly = true;
  rc.far = maxR;
  const a = nrm(axis);
  const u = nrm(cross(a, Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const w = cross(a, u);
  let c = p, rad = 0;
  for (let k = 0; k < rounds; k++) {
    const hits: V[] = [];
    for (let i = 0; i < rays; i++) {
      const t = (i / rays) * Math.PI * 2;
      const d: V = [u[0] * Math.cos(t) + w[0] * Math.sin(t), u[1] * Math.cos(t) + w[1] * Math.sin(t), u[2] * Math.cos(t) + w[2] * Math.sin(t)];
      rc.ray = new Ray(new Vector3(...c), new Vector3(...d));
      const h = rc.intersectObject(mesh)[0];
      if (h) hits.push([h.point.x, h.point.y, h.point.z]);
    }
    if (hits.length < rays * 0.6) break;
    const m: V = [0, 0, 0];
    for (const h of hits) for (let i = 0; i < 3; i++) m[i] += h[i] / hits.length;
    rad = hits.reduce((s, h) => s + Math.hypot(...sub(h, m)), 0) / hits.length;
    c = m;
  }
  return { p: c, r: rad };
}

if (process.argv[1]?.endsWith("rigfit.ts")) {
  const mesh = loadMesh();
  const out: Record<string, V> = { ...GUESS };
  const radius: Record<string, number> = {};
  for (const ch of CHAINS)
    for (let i = 0; i < ch.length; i++) {
      const n = ch[i];
      if (!REFINE.has(n)) continue;
      const prev = GUESS[ch[Math.max(0, i - 1)]], next = GUESS[ch[Math.min(ch.length - 1, i + 1)]];
      const r = centre(mesh, GUESS[n], sub(next, prev));
      const mv = Math.hypot(...sub(r.p, GUESS[n]));
      if (r.r > 0 && mv < 0.035) out[n] = r.p.map((x) => +x.toFixed(4)) as V;
      radius[n] = +r.r.toFixed(3);
      const moved = Math.hypot(...sub(r.p, GUESS[n]));
      console.log(n.padEnd(12), GUESS[n].join(","), "→", out[n].join(","), `moved ${(moved * 100).toFixed(1)} cm, r ${(r.r * 100).toFixed(1)} cm`);
    }
  const parents: Record<string, string> = {};
  for (const ch of CHAINS) for (let i = 1; i < ch.length; i++) parents[ch[i]] = ch[i - 1];
  parents.clavicle_l = parents.clavicle_r = "chest";
  parents.thigh_l = parents.thigh_r = "pelvis";
  writeFileSync("dev/operator/rig/joints.json", JSON.stringify(out, null, 1));
  writeFileSync("dev/operator/rig/parents.json", JSON.stringify(parents));
  writeFileSync("dev/operator/rig/radius.json", JSON.stringify(radius));
}
