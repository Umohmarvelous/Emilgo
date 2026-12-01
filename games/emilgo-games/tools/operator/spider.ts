// Dev only: the Black Spider (the owner's "black_spider_warrior_character_3d_model_free-animated", rigged by the
// same auto-rigger as the warrior: 66 joints, 3 walk clips, one textured piece of 18,750 triangles), the game's
// DEFAULT operator from 1 Dec 2026 (the owner: "this new rigged model for the male … replaced as the default and
// the female warrior … goes to the store").
//   tsx tools/operator/spider.ts   → src/world/human/op/spider.bin (+ .lite.bin, .webp)
//
// He stands in an A-pose (arms out ~45°); the game's skeleton rests with the arms hanging (its clips are keyed
// from that rest), so his arms are first lowered on his own rig (linear blend skinning, the rigger's weights:
// the upper arm about the shoulder; a little of it at the clavicle, so the shoulder keeps its volume) to hang
// as the warrior's do (~12° out), and that pose is his bind pose. Then he is bound onto the game's bones exactly
// as she is (tools/operator/jbw-game.ts): his joints are game bones, his weights on them, four detail levels,
// his texture as WebP beside the body.
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix4, Quaternion, Vector3 } from "three";
import sharp from "sharp";
import { writeGameBody } from "./jbw-game";

const SRC = "../../assets/models/characters/black_spider_warrior_character_3d_model_free-animated.glb";
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(SRC);
const root = doc.getRoot();
const node = root.listNodes().find((n) => n.getMesh())!;
const prim = node.getMesh()!.listPrimitives()[0];
const skin = node.getSkin()!;
const joints = skin.listJoints().map((j) => j.getName());
const ibm = Array.from(skin.getInverseBindMatrices()!.getArray()!);
const get = (name: string, n: number) => { const a = prim.getAttribute(name)!, c = a.getCount(), out = new Float32Array(c * n), e: number[] = []; for (let i = 0; i < c; i++) { a.getElement(i, e); for (let k = 0; k < n; k++) out[i * n + k] = e[k]; } return out; };
const P = get("POSITION", 3), N = get("NORMAL", 3), UV = get("TEXCOORD_0", 2), Jf = get("JOINTS_0", 4), W = get("WEIGHTS_0", 4);
const J = Uint16Array.from(Jf);
const I = Uint32Array.from(prim.getIndices()!.getArray()!);
const NV = P.length / 3;
console.log(`black spider: ${NV} vertices, ${I.length / 3} triangles, ${joints.length} joints`);

// ---- his joints in the bind pose (mesh frame: ground at y 0)
const B = joints.map((_, j) => new Matrix4().fromArray(ibm, j * 16).invert());
const pos = (n: string) => new Vector3().setFromMatrixPosition(B[joints.indexOf(n)]);
// ---- lower the arms: per joint, a rigid move in the mesh frame (identity for all but the arms)
const M = joints.map(() => new Matrix4());
const sub = (s: string) => joints.map((n, j) => (/^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_/.test(n) && n.endsWith(`_${s}`) ? j : -1)).filter((j) => j >= 0);
for (const s of ["l", "r"] as const) {
  const sh = pos(`upperarm_${s}`), el = pos(`lowerarm_${s}`), cl = pos(`clavicle_${s}`);
  const d = el.clone().sub(sh).normalize();
  const side = s === "l" ? 1 : -1;
  const t = new Vector3(side * Math.sin((12 * Math.PI) / 180), -Math.cos((12 * Math.PI) / 180), d.z).normalize();
  const full = new Quaternion().setFromUnitVectors(d, t);
  // a fifth of the turn at the clavicle (about its own root), the rest at the shoulder
  const qc = new Quaternion().slerp(full, 0.2), qa = full.clone().multiply(qc.clone().invert());
  const about = (p: Vector3, q: Quaternion) => new Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new Matrix4().makeRotationFromQuaternion(q)).multiply(new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const C = about(cl, qc);
  M[joints.indexOf(`clavicle_${s}`)] = C;
  const sh2 = sh.clone().applyMatrix4(C);
  const A = about(sh2, qa).multiply(C);
  for (const j of sub(s)) M[j] = A;
  console.log(`arm ${s}: ${((Math.acos(Math.max(-1, Math.min(1, d.dot(new Vector3(0, -1, 0))))) * 180) / Math.PI).toFixed(1)}° out → 12°`);
}
// ---- the mesh in the new pose (and the joints)
const P2 = new Float32Array(NV * 3), N2 = new Float32Array(NV * 3);
{
  const v = new Vector3(), n = new Vector3(), acc = new Vector3(), accN = new Vector3(), m3 = new Matrix4();
  for (let i = 0; i < NV; i++) {
    acc.set(0, 0, 0); accN.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = W[i * 4 + k];
      if (w <= 0) continue;
      const Mj = M[J[i * 4 + k]];
      v.fromArray(P, i * 3).applyMatrix4(Mj); acc.addScaledVector(v, w);
      m3.extractRotation(Mj); n.fromArray(N, i * 3).applyMatrix4(m3); accN.addScaledVector(n, w);
    }
    acc.toArray(P2, i * 3); accN.normalize().toArray(N2, i * 3);
  }
}
// new inverse binds: the joints moved with their arm (rotations don't matter to the game: positions only)
const ibm2: number[] = [];
joints.forEach((_, j) => { const b = M[j].clone().multiply(B[j]); ibm2.push(...b.invert().toArray()); });

// ---- texture: the rigger's JPEG as WebP
const img = root.listTextures()[0].getImage()!;
const tex = await sharp(Buffer.from(img)).webp({ quality: 84 }).toBuffer();
// each vertex's colour (a 3×3 average round its UV), for the far levels
const col = new Uint8Array(NV * 3);
{
  const { data, info } = await sharp(Buffer.from(img)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const Wt = info.width, Ht = info.height;
  for (let i = 0; i < NV; i++) {
    const x0 = Math.floor(UV[i * 2] * Wt), y0 = Math.floor(UV[i * 2 + 1] * Ht), sum = [0, 0, 0];
    let k = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = Math.min(Wt - 1, Math.max(0, x0 + dx)), y = Math.min(Ht - 1, Math.max(0, y0 + dy)), o = (y * Wt + x) * 3;
      sum[0] += data[o]; sum[1] += data[o + 1]; sum[2] += data[o + 2]; k++;
    }
    col.set(sum.map((s) => Math.round(s / k)), i * 3);
  }
}

let top = 0;
for (let i = 0; i < NV; i++) top = Math.max(top, P2[i * 3 + 1]);
console.log(`height in the file ${top.toFixed(3)}; hips at ${pos("pelvis").y.toFixed(3)}`);
const HEIGHT = Number(process.env.HEIGHT ?? 1.78); // to the top of his hood
await writeGameBody({
  P: P2, N: N2, J, W, lab: new Uint8Array(NV), I,
  DI: new Uint16Array(NV * 4), DW: new Uint8Array(NV * 4),
  labels: ["body"], joints, ibm: ibm2,
  particles: { rest: [], parent: [], hostJ: [], hostW: [], chain: [] }, chains: [], capsules: [], sockets: [],
  skull: { c: [0, 0, 0], r: [0, 0, 0] },
  ground: 0, height: HEIGHT, UV, tex, col,
  levels: [2500, 5000, 12400, I.length / 3],
  budget: [[500, 0], [1000, 0], [2000, 0], [4200, 0]],
}, "src/world/human/op/spider");
void readFileSync;
