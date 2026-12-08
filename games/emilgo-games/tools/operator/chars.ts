// Dev only (8 Dec 2026, the owner: "download more lightweight characters" for the store): Sketchfab characters on
// Mixamo rigs, made into operators the game wears like the African Warrior (warriorNative.ts, op.ts CHAR_SPEC), each
// on its own skeleton and clips. Per character:
//   - every skinned piece and every rigid piece riding a bone (armour, a helmet) merged into one skinned mesh (a
//     rigid piece: skinned wholly to the bone it rides), the weapons dropped (the game hands out its own);
//   - its materials' colour textures side by side in one atlas (a WebP), the rest (normal, metal, glow) dropped;
//   - scaled to HEIGHT metres in its own skin space (the game reads its rest joints from the bind matrices), its
//     joints renamed without the exporter's "_NN" (mixamorig:Hips_34 → mixamorig:Hips), so NATIVE_BONE_MAP fits;
//   - meshopt-compressed, as his.
//   tsx tools/operator/chars.ts [id …]   → src/world/human/op/char_<id>.glb
// The models are CC BY 4.0 (tools/assets/in/CREDITS.md; shop/kit.ts and the credits list name them).
import { writeFileSync } from "node:fs";
import { type Node, NodeIO, type Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune, quantize, resample } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { Matrix3, Matrix4, Vector3 } from "three";

interface CharSrc {
  uid: string;
  /** Rigid pieces (node names, without the "_NN") that are weapons: left out. */
  drop: RegExp;
  /** Clips kept (the rest are dropped). */
  clips: string[];
  /** Marks painted out of its first texture (x, y, w, h in px of TILE): another's logo, filled with the cloth's own
   *  colour (the median of the rect's darker half). */
  cover?: [number, number, number, number][];
}
const CHARS: Record<string, CharSrc> = {
  // "Futuristic soldier (lowpoly)" by SlagPerch 3D (CC BY 4.0)
  // (his vest's "BLEND" and the Blender logo, back and front, painted out)
  soldier: { uid: "5ebade1ccbff4adb91ddd3a4d1fcd541", drop: /^Gun/, clips: ["Idle", "Walk", "Run"], cover: [[128, 92, 104, 106], [228, 296, 62, 66]] },
  // "Viking (lowpoly)" by SlagPerch 3D (CC BY 4.0)
  viking: { uid: "57344ed1b37a4bbdac3b1481f8a85a65", drop: /^(Sword|Sheath)/, clips: ["Idle", "Walk", "Run"] },
};
/** His height, near enough the African Warrior's (m). */
const HEIGHT = 1.8;
/** Each material's square in the atlas (px). */
const TILE = 1024;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const strip = (n: string) => n.replace(/_\d+$/, "");

for (const id of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CHARS)) {
  const c = CHARS[id];
  const doc = await io.read(`tools/assets/in/${c.uid}/${c.uid}.glb`);
  const root = doc.getRoot();
  const buf = root.listBuffers()[0];
  const skin = root.listSkins()[0];
  const joints = skin.listJoints();
  const ibmAcc = skin.getInverseBindMatrices()!;
  const ibm = joints.map((_, j) => new Matrix4().fromArray(Array.from(ibmAcc.getArray()!.slice(j * 16, j * 16 + 16))));
  const parentOf = new Map<Node, Node>();
  for (const n of root.listNodes()) for (const ch of n.listChildren()) parentOf.set(ch, n);
  const local = (n: Node) => new Matrix4().fromArray(n.getMatrix());

  // The pieces, in skin space at the bind.
  const mats = root.listMaterials();
  const P: number[] = [], Nn: number[] = [], UV: number[] = [], J: number[] = [], W: number[] = [], I: number[] = [];
  const add = (prim: Primitive, toSkin: Matrix4 | null, bone: number) => {
    const base = P.length / 3;
    const pos = prim.getAttribute("POSITION")!, nor = prim.getAttribute("NORMAL"), uv = prim.getAttribute("TEXCOORD_0");
    const ja = prim.getAttribute("JOINTS_0"), wa = prim.getAttribute("WEIGHTS_0");
    const slot = Math.max(0, mats.indexOf(prim.getMaterial()!));
    const nm = toSkin ? new Matrix3().getNormalMatrix(toSkin) : null;
    const v = new Vector3(), el: number[] = [], e4: number[] = [];
    for (let i = 0; i < pos.getCount(); i++) {
      v.fromArray(pos.getElement(i, el));
      if (toSkin) v.applyMatrix4(toSkin);
      P.push(v.x, v.y, v.z);
      if (nor) { v.fromArray(nor.getElement(i, el)); if (nm) v.applyMatrix3(nm).normalize(); Nn.push(v.x, v.y, v.z); } else Nn.push(0, 1, 0);
      const [u, w] = uv ? uv.getElement(i, el) : [0, 0];
      // (side by side: material k's square is the k-th; a UV a hair outside [0,1] is kept inside its square)
      UV.push((slot + Math.min(0.999, Math.max(0.001, u))) / mats.length, Math.min(0.999, Math.max(0.001, w)));
      if (ja && wa) { J.push(...ja.getElement(i, e4)); W.push(...wa.getElement(i, e4)); } else { J.push(bone, 0, 0, 0); W.push(1, 0, 0, 0); }
    }
    const ix = prim.getIndices()!.getArray()!;
    for (let t = 0; t < ix.length; t++) I.push(base + ix[t]);
  };
  let skinned: Node | null = null;
  let dropped = 0;
  for (const n of root.listNodes()) {
    const mesh = n.getMesh();
    if (!mesh) continue;
    if (n.getSkin()) {
      skinned ??= n;
      for (const p of mesh.listPrimitives()) add(p, null, 0);
      continue;
    }
    // A rigid piece: the bone it rides, and where it sits from that bone at the bind.
    let b: Node | undefined = n, chain = new Matrix4(), name = "";
    while (b && !joints.includes(b)) { chain = local(b).multiply(chain); name = strip(b.getName()) || name; b = parentOf.get(b); }
    const holder = [n, parentOf.get(n)].map((x) => (x ? strip(x.getName()) : ""));
    if (!b || holder.some((h) => c.drop.test(h))) { dropped++; continue; }
    const j = joints.indexOf(b);
    const toSkin = ibm[j].clone().invert().multiply(chain);
    for (const p of mesh.listPrimitives()) add(p, toSkin, j);
  }
  if (!skinned) throw new Error(`${id}: no skinned mesh`);

  // His size: HEIGHT from his lowest to his highest vertex.
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
  const k = HEIGHT / (hi - lo);
  for (let i = 0; i < P.length; i++) P[i] *= k;
  const ibmOut = new Float32Array(joints.length * 16);
  ibm.forEach((m, j) => {
    const bind = m.clone().invert();
    bind.elements[12] *= k; bind.elements[13] *= k; bind.elements[14] *= k;
    ibmOut.set(bind.invert().elements, j * 16);
  });
  ibmAcc.setArray(ibmOut);
  for (const jn of joints) jn.setTranslation(jn.getTranslation().map((x) => x * k) as [number, number, number]);
  for (const a of root.listAnimations()) {
    if (!c.clips.includes(a.getName())) { a.dispose(); continue; }
    for (const ch of a.listChannels()) {
      if (ch.getTargetPath() !== "translation" || !joints.includes(ch.getTargetNode()!)) continue;
      const out = ch.getSampler()!.getOutput()!;
      out.setArray((out.getArray() as Float32Array).map((x) => x * k));
    }
  }
  for (const jn of joints) jn.setName(strip(jn.getName()));

  // The atlas: each material's colour texture in its square.
  const tiles = await Promise.all(
    mats.map(async (m) => {
      const img = m.getBaseColorTexture()?.getImage();
      return img ? sharp(Buffer.from(img)).resize(TILE, TILE).png().toBuffer() : sharp({ create: { width: TILE, height: TILE, channels: 3, background: "#888" } }).png().toBuffer();
    }),
  );
  if (c.cover?.length) {
    const { data, info } = await sharp(tiles[0]).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const [x0, y0, w, h] of c.cover) {
      const px: [number, number, number][] = [];
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const o = (y * info.width + x) * 3; px.push([data[o], data[o + 1], data[o + 2]]); }
      px.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
      const dark = px.slice(0, px.length >> 1);
      const med = [0, 1, 2].map((k) => dark.map((p) => p[k]).sort((a, b) => a - b)[dark.length >> 1]);
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const o = (y * info.width + x) * 3; data[o] = med[0]; data[o + 1] = med[1]; data[o + 2] = med[2]; }
    }
    tiles[0] = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
  }
  const atlas = await sharp({ create: { width: TILE * mats.length, height: TILE, channels: 3, background: "#000" } })
    .composite(tiles.map((input, i) => ({ input, left: i * TILE, top: 0 })))
    .webp({ quality: 80 })
    .toBuffer();

  // One mesh, one material, on the first skinned node; every other mesh gone.
  const tex = doc.createTexture("atlas").setImage(new Uint8Array(atlas)).setMimeType("image/webp");
  const mat = doc.createMaterial(id).setBaseColorTexture(tex).setRoughnessFactor(0.75).setMetallicFactor(0);
  const acc = (type: "SCALAR" | "VEC2" | "VEC3" | "VEC4", a: Float32Array | Uint8Array | Uint16Array | Uint32Array) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf);
  const prim = doc
    .createPrimitive()
    .setMaterial(mat)
    .setAttribute("POSITION", acc("VEC3", Float32Array.from(P)))
    .setAttribute("NORMAL", acc("VEC3", Float32Array.from(Nn)))
    .setAttribute("TEXCOORD_0", acc("VEC2", Float32Array.from(UV)))
    .setAttribute("JOINTS_0", acc("VEC4", Uint8Array.from(J)))
    .setAttribute("WEIGHTS_0", acc("VEC4", Float32Array.from(W)))
    .setIndices(acc("SCALAR", P.length / 3 > 65535 ? Uint32Array.from(I) : Uint16Array.from(I)));
  for (const n of root.listNodes()) if (n.getMesh() && n !== skinned) n.setMesh(null);
  skinned.setMesh(doc.createMesh(id).addPrimitive(prim));
  for (const m of root.listMeshes()) if (m !== skinned.getMesh()) m.dispose();
  for (const m of mats) m.dispose();
  for (const t of root.listTextures()) if (t !== tex) t.dispose();

  await doc.transform(resample(), prune({ keepLeaves: true }), quantize({ pattern: /^(NORMAL|TEXCOORD_0|WEIGHTS_0)$/, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const bin = await io.writeBinary(doc);
  const out = `src/world/human/op/char_${id}.glb`;
  writeFileSync(out, bin);
  console.log(`${id}: ${P.length / 3} vertices, ${I.length / 3} triangles, ×${k.toFixed(3)}, ${dropped} weapon pieces dropped → ${out} ${(bin.byteLength / 1e6).toFixed(2)} MB; clips ${root.listAnimations().map((a) => a.getName()).join(", ")}`);
}
