// Dev only: the warrior as the game's operator body, called at the end of the bake (tools/operator/jbw.ts).
// The game has its own skeleton (src/world/human/skeleton.ts: 57 bones, no rest rotations, standing
// facing +Z with the arms hanging) and its own animator, mocap clips and dances; her rig has the same
// rest (facing +Z, arms down), so she is bound straight onto the game's bones:
//   - each of her joints is a game bone (pelvis → hips, spine_01 → spine, spine_02/03 → chest, …), and
//     the game bones rest where her joints are; fingers and face bones (which carry no weight on her)
//     keep the old operator's offsets from the hand and the head (tools/operator/game-rest.json);
//   - she is scaled to the old operator's height (1.69 m), so the game's hitboxes, eyes and clips fit;
//   - four detail levels (meshopt, aware of her parts and normals) over one vertex list, as the game's
//     body files are; the app's lite file has levels 0–2;
//   - her chains (the dread, earrings, beads, skirt, tie, necklaces, breasts) go with her, on game bones;
//   - her spear rides on her back (her hands hold the game's guns).
// Writes src/world/human/op/jbw.bin and jbw.lite.bin (read by src/world/human/op.ts).
import { readFileSync, writeFileSync } from "node:fs";
import { Matrix4, Quaternion, Vector3 } from "three";
import { MeshoptSimplifier } from "meshoptimizer";
import { BONES, PARENT, type BoneName } from "../../src/world/human/skeleton";

export interface GameBodyIn {
  P: Float32Array; N: Float32Array; J: Uint16Array; W: Float32Array; lab: Uint8Array; I: Uint32Array; // ground frame
  DI: Uint16Array; DW: Uint8Array;
  labels: string[]; joints: string[]; ibm: number[]; // ibm: the file frame (ground at y −0.95)
  particles: { rest: number[]; parent: number[]; hostJ: number[]; hostW: number[]; chain: number[] }; // rest: file frame
  chains: { name: string; first: number; count: number; feel: Record<string, number> }[];
  capsules: [string, string, number][];
  sockets: { name: string; joint: string; at: number[] }[];
  /** her skull (ground frame): the ellipsoid the shaved head was rebuilt on, for fitting hair items */
  skull: { c: number[]; r: number[] };
}

const HEIGHT = 1.69; // the old operator's
const LEVELS = [1500, 3500, 8000, 20000]; // triangles
// her joints → the game's bones (anything else: its nearest mapped ancestor)
const MAP: Record<string, BoneName> = {
  pelvis: "hips", spine_01: "spine", spine_02: "chest", spine_03: "chest", neck_01: "neck", head: "head",
  clavicle_l: "clavL", upperarm_l: "upperArmL", lowerarm_l: "foreArmL", hand_l: "handL", thigh_l: "thighL", calf_l: "shinL", foot_l: "footL", ball_l: "toeL",
  clavicle_r: "clavR", upperarm_r: "upperArmR", lowerarm_r: "foreArmR", hand_r: "handR", thigh_r: "thighR", calf_r: "shinR", foot_r: "footR", ball_r: "toeR",
};

export async function writeGameBody(d: GameBodyIn, out = "src/world/human/op/jbw"): Promise<void> {
  const NV = d.P.length / 3;
  const old = JSON.parse(readFileSync("tools/operator/game-rest.json", "utf8")) as { hand: Record<string, number[]>; head: Record<string, number[]> };
  // ---- scale: her height (the top of her head, not the hair) to the operator's
  let top = 0;
  const hairL = new Set(["dread", "cuff"].map((n) => d.labels.indexOf(n)));
  for (let v = 0; v < NV; v++) if (!hairL.has(d.lab[v])) top = Math.max(top, d.P[v * 3 + 1]);
  const k = HEIGHT / top;
  // ---- her joints' rest positions (ground frame, scaled), and the game's rest from them
  const jpos = d.joints.map((_, j) => { const v = new Vector3().applyMatrix4(new Matrix4().fromArray(d.ibm, j * 16).invert()); return [v.x * k, (v.y + 0.95) * k, v.z * k]; });
  const J = (n: string) => jpos[d.joints.indexOf(n)];
  const rest = {} as Record<BoneName, number[]>;
  rest.root = [0, 0, 0];
  for (const [jn, b] of Object.entries(MAP)) if (jn !== "spine_03") rest[b] = J(jn);
  for (const s of ["L", "R"] as const) for (const [f, o] of Object.entries(old.hand)) if (f.endsWith(s)) rest[f as BoneName] = rest[`hand${s}`].map((x, i) => x + o[i]);
  for (const [f, o] of Object.entries(old.head)) rest[f as BoneName] = rest.head.map((x, i) => x + o[i]);
  for (const b of BONES) if (!rest[b]) throw new Error(`no rest for ${b}`);
  // ---- her joints → game bone indices
  const parentOf = (j: number): number => {
    const name = d.joints[j];
    // glTF joints come parent-first in her file; walk up by name: the nearest mapped one
    return MAP[name] ? BONES.indexOf(MAP[name]) : -1;
  };
  const jParent = jointParents(d);
  const g = d.joints.map((_, j) => { let x = j; while (x >= 0 && parentOf(x) < 0) x = jParent[x]; return x >= 0 ? parentOf(x) : BONES.indexOf("hips"); });
  // ---- vertices: scaled, weights on game bones
  const P = new Float32Array(NV * 3);
  for (let v = 0; v < NV * 3; v++) P[v] = d.P[v] * k;
  // ---- her spear: in the game her hands hold its guns, so it rides on her back, the blade up over her
  // right shoulder, on the chest bone
  const spearL = new Set(["shaft", "blade"].map((n) => d.labels.indexOf(n)));
  const spear: number[] = [];
  for (let v = 0; v < NV; v++) if (spearL.has(d.lab[v])) spear.push(v);
  const Nn = Float32Array.from(d.N);
  const onBack = new Uint8Array(NV);
  if (spear.length) {
    const c = new Vector3(), a = new Vector3(), lo = new Vector3(), hi = new Vector3();
    for (const v of spear) c.add(new Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]));
    c.divideScalar(spear.length);
    // its axis: from the lowest point to the highest (the blade is down, in her hand)
    let ylo = Infinity, yhi = -Infinity;
    for (const v of spear) { const y = P[v * 3 + 1]; if (y < ylo) { ylo = y; lo.set(P[v * 3], y, P[v * 3 + 2]); } if (y > yhi) { yhi = y; hi.set(P[v * 3], y, P[v * 3 + 2]); } }
    a.subVectors(lo, hi).normalize(); // towards the blade
    let backZ = Infinity;
    for (let v = 0; v < NV; v++) if (Math.abs(P[v * 3]) < 0.06 && Math.abs(P[v * 3 + 1] - 1.12) < 0.06 && !spearL.has(d.lab[v])) backZ = Math.min(backZ, P[v * 3 + 2]);
    const at = new Vector3(0, 1.12, backZ - 0.035), dir = new Vector3(-0.42, 0.9, -0.04).normalize();
    const R = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(a, dir));
    const p = new Vector3(), n = new Vector3();
    for (const v of spear) {
      p.set(P[v * 3] - c.x, P[v * 3 + 1] - c.y, P[v * 3 + 2] - c.z).applyMatrix4(R).add(at);
      P.set([p.x, p.y, p.z], v * 3);
      n.fromArray(Nn, v * 3).applyMatrix4(R);
      Nn.set([n.x, n.y, n.z], v * 3);
      onBack[v] = 1;
    }
    console.log(`spear onto her back: ${spear.length} vertices, centre ${at.toArray().map((x) => x.toFixed(2))}`);
  }
  const GJ = new Uint8Array(NV * 4), GW = new Uint8Array(NV * 4);
  for (let v = 0; v < NV; v++) {
    const m = new Map<number, number>();
    if (onBack[v]) m.set(BONES.indexOf("chest"), 1);
    else for (let c = 0; c < 4; c++) { const w = d.W[v * 4 + c]; if (w > 0) { const b = g[d.J[v * 4 + c]]; m.set(b, (m.get(b) ?? 0) + w); } }
    const top4 = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), s = top4.reduce((a, [, w]) => a + w, 0) || 1;
    const q = top4.map(([, w]) => Math.round((w / s) * 255));
    q[0] += 255 - q.reduce((a, b) => a + b, 0);
    top4.forEach(([b], c) => { GJ[v * 4 + c] = b; GW[v * 4 + c] = q[c]; });
  }
  // ---- the detail levels: each from the next finer, keeping her parts' borders and her shading
  await MeshoptSimplifier.ready;
  MeshoptSimplifier.useExperimentalFeatures = true;
  const attr = new Float32Array(NV * 4);
  for (let v = 0; v < NV; v++) { attr[v * 4] = Nn[v * 3]; attr[v * 4 + 1] = Nn[v * 3 + 1]; attr[v * 4 + 2] = Nn[v * 3 + 2]; attr[v * 4 + 3] = d.lab[v]; }
  // her head and her hair get their own share of each level (simplified alone, the seams locked), or the
  // skirt's folds and the beads would take every triangle and leave her face a blob
  const HEAD = BONES.indexOf("head"), headL = new Set(["skin", "earring"].map((n) => d.labels.indexOf(n)));
  const region = new Uint8Array(NV); // 0 body, 1 head, 2 hair
  for (let v = 0; v < NV; v++) region[v] = hairL.has(d.lab[v]) ? 2 : headL.has(d.lab[v]) && GJ[v * 4] === HEAD && GW[v * 4] > 128 ? 1 : 0;
  const BUDGET = [[350, 120], [800, 250], [2200, 600], [5500, 1400]]; // [head, hair] per level
  const levels: Uint32Array[] = [];
  let src = d.I;
  for (let li = LEVELS.length - 1; li >= 0; li--) {
    const parts: number[][] = [[], [], []];
    for (let t = 0; t < src.length; t += 3) {
      const a = region[src[t]], b = region[src[t + 1]], c = region[src[t + 2]];
      parts[a === b && b === c ? a : 0].push(src[t], src[t + 1], src[t + 2]);
    }
    // the seams: vertices used by more than one part stay
    const seen = new Uint8Array(NV), lock = new Uint8Array(NV);
    parts.forEach((ix, r) => { for (const v of ix) seen[v] |= 1 << r; });
    for (let v = 0; v < NV; v++) if (seen[v] && (seen[v] & (seen[v] - 1))) lock[v] = 1;
    const want = [LEVELS[li] - BUDGET[li][0] - BUDGET[li][1], BUDGET[li][0], BUDGET[li][1]];
    const out: number[] = [];
    parts.forEach((ix, r) => {
      if (!ix.length) return;
      const [res] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(ix), P, 3, attr, 4, [0.3, 0.3, 0.3, 4], lock, Math.min(ix.length, want[r] * 3), 0.2, []);
      for (const v of res) out.push(v);
    });
    levels[li] = Uint32Array.from(out); src = levels[li];
    console.log(`game level ${li}: ${out.length / 3} triangles (head ${want[1]}, hair ${want[2]} wanted)`);
  }
  const write = (file: string, use: number) => {
    // only the vertices the finest level kept here uses, in order
    const map = new Int32Array(NV).fill(-1), keep: number[] = [];
    for (const v of levels[use]) if (map[v] < 0) { map[v] = keep.length; keep.push(v); }
    const n = keep.length;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const v of keep) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], P[v * 3 + c]); mx[c] = Math.max(mx[c], P[v * 3 + c]); }
    const pos = new Int16Array(n * 3), nor = new Int8Array(n * 3), reg = new Uint8Array(n), ji = new Uint8Array(n * 4), jw = new Uint8Array(n * 4), pal = new Uint8Array(n * 4), acc = new Uint8Array(n);
    const di = new Uint8Array(n * 4), dw = new Uint8Array(n * 4);
    keep.forEach((v, i) => {
      for (let c = 0; c < 3; c++) {
        pos[i * 3 + c] = Math.round(((P[v * 3 + c] - mn[c]) / (mx[c] - mn[c])) * 65535 - 32768);
        nor[i * 3 + c] = Math.round(Nn[v * 3 + c] * 127);
      }
      reg[i] = d.lab[v];
      for (let c = 0; c < 4; c++) { ji[i * 4 + c] = GJ[v * 4 + c]; jw[i * 4 + c] = GW[v * 4 + c]; di[i * 4 + c] = d.DI[v * 4 + c]; dw[i * 4 + c] = d.DW[v * 4 + c]; }
    });
    const wide = n > 65535;
    const lv = levels.slice(0, use + 1).map((l) => { const a = wide ? new Uint32Array(l.length) : new Uint16Array(l.length); for (let i = 0; i < l.length; i++) a[i] = map[l[i]]; return a; });
    const head = {
      n, mn, mx, wide, levels: lv.map((l) => l.length), labels: d.labels,
      skull: { c: d.skull.c.map((x) => +(x * k).toFixed(4)), r: d.skull.r.map((x) => +(x * k).toFixed(4)) },
      rest: Object.fromEntries(BONES.map((b) => [b, rest[b].map((x) => +x.toFixed(5))])),
      dyn: {
        scale: k,
        particles: {
          rest: d.particles.rest.map((x, i) => +((i % 3 === 1 ? x + 0.95 : x) * k).toFixed(5)),
          parent: d.particles.parent, chain: d.particles.chain,
          hostJ: d.particles.hostJ.map((j) => g[j]), hostW: d.particles.hostW,
        },
        chains: d.chains,
        capsules: d.capsules.map(([a, b, r]) => [MAP[a] ?? a, MAP[b] ?? (b === "head_leaf" ? "jaw" : b), +(r * k).toFixed(4)]),
        sockets: d.sockets.map((s) => ({ name: s.name, bone: MAP[s.joint], at: [s.at[0] * k, (s.at[1] + 0.95) * k, s.at[2] * k].map((x) => +x.toFixed(4)) })),
      },
    };
    const json = Buffer.from(JSON.stringify(head));
    const parts: Buffer[] = [];
    const pad = (b: Buffer) => { parts.push(b); const r = (4 - (b.length % 4)) % 4; if (r) parts.push(Buffer.alloc(r)); };
    const hdr = Buffer.alloc(8); hdr.write("JBW1", 0); hdr.writeUInt32LE(json.length, 4);
    parts.push(hdr); pad(json);
    for (const a of [pos, nor, reg, ji, jw, pal, acc]) pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    for (const a of lv) pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    for (const a of [di, dw]) pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    const buf = Buffer.concat(parts);
    writeFileSync(file, buf);
    console.log(`${file}: ${n} vertices, levels ${lv.map((l) => l.length / 3).join(" / ")} triangles, ${(buf.length / 1e3).toFixed(0)} KB`);
  };
  write(`${out}.bin`, LEVELS.length - 1);
  write(`${out}.lite.bin`, 2);
  console.log(`game body: scaled ×${k.toFixed(3)} to ${HEIGHT} m; hips at ${rest.hips.map((x) => x.toFixed(3))}`);
}

/** Each joint's parent index, from her file's skin (inverse binds give positions only, so the hierarchy is read by name). */
function jointParents(d: GameBodyIn): number[] {
  const par: Record<string, string> = {
    pelvis: "root", spine_01: "pelvis", spine_02: "spine_01", spine_03: "spine_02", neck_01: "spine_03", head: "neck_01",
  };
  return d.joints.map((n) => {
    if (par[n]) return d.joints.indexOf(par[n]);
    const s = n.match(/_(l|r)$/)?.[1];
    if (/^clavicle/.test(n)) return d.joints.indexOf("spine_03");
    if (/^upperarm/.test(n)) return d.joints.indexOf(`clavicle_${s}`);
    if (/^lowerarm/.test(n)) return d.joints.indexOf(`upperarm_${s}`);
    if (/^hand/.test(n)) return d.joints.indexOf(`lowerarm_${s}`);
    if (/^(thumb|index|middle|ring|pinky)/.test(n)) return d.joints.indexOf(`hand_${s}`);
    if (/^thigh/.test(n)) return d.joints.indexOf("pelvis");
    if (/^calf/.test(n)) return d.joints.indexOf(`thigh_${s}`);
    if (/^foot/.test(n)) return d.joints.indexOf(`calf_${s}`);
    if (/^ball/.test(n)) return d.joints.indexOf(`foot_${s}`);
    if (/^head_leaf/.test(n)) return d.joints.indexOf("head");
    return -1;
  });
}
void PARENT;
