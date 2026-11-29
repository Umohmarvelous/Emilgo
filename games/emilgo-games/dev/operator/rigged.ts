// Dev only: the archer on her own rig (tools/operator/rig.ts). ?view=&clip=&t=&bones=1&weights=1&pose=archer
import {
  ACESFilmicToneMapping, Bone, Quaternion, BufferAttribute, BufferGeometry, CircleGeometry, Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Scene, Skeleton, SkeletonHelper,
  SkinnedMesh, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { archerMaterial } from "./lib/archerPaint";
import { Springs, loadMoves, type Clip, type Pose } from "./lib/moves";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("c") as HTMLCanvasElement;
const r = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(Math.min(2, devicePixelRatio));
r.outputColorSpace = SRGBColorSpace;
r.toneMapping = ACESFilmicToneMapping;
r.shadowMap.enabled = true;
r.shadowMap.type = PCFSoftShadowMap;
const scene = new Scene();
scene.background = new Color(0x1a1b20);
scene.environment = new PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;
const key = new DirectionalLight(0xfff1de, 2.8);
key.position.set(1.6, 3.2, 2.4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.4, bottom: -0.5 });
key.shadow.bias = -0.0004;
const rim = new DirectionalLight(0xc9d8ff, 1.6);
rim.position.set(-2, 2.2, -2.4);
scene.add(key, rim, new HemisphereLight(0xd8e0ff, 0x2a2118, 0.35));
const floor = new Mesh(new CircleGeometry(2.5, 64), new MeshStandardMaterial({ color: 0x24252b, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const cam = new PerspectiveCamera(30, 1, 0.02, 60);
const controls = new OrbitControls(cam, canvas);
controls.enableDamping = true;

const dec = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer;
interface RigJson { mat?: string; head?: [number, number, number]; bones: { name: string; parent: string | null; kind: string; deform: boolean; rest: number[]; archer: number[] }[]; pos: string; archerPos: string; idx: string; skinIndex: string; skinWeight: string; color?: string }
const lod = q.get("lod") ?? "lod0";
const RJ: RigJson = await fetch(new URL(`./out/archer-rig-${lod}.json`, import.meta.url).href + `?t=${Date.now()}`).then((x) => x.json());
export const rigJson = RJ;

const g = new BufferGeometry();
g.setAttribute("position", new BufferAttribute(new Float32Array(dec(q.get("pose") === "archer" ? RJ.archerPos : RJ.pos)), 3));
if (q.get("pose") === "archer") { const p = g.attributes.position.array as Float32Array; for (let i = 1; i < p.length; i += 3) p[i] += 0; }
g.setIndex(new BufferAttribute(new Uint32Array(dec(RJ.idx)), 1));
g.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(dec(RJ.skinIndex)), 4));
g.setAttribute("skinWeight", new BufferAttribute(new Float32Array(dec(RJ.skinWeight)), 4));
if (RJ.color) g.setAttribute("color", new BufferAttribute(new Uint8Array(dec(RJ.color)), 3, true));
g.computeVertexNormals();

// weight debug: colour each vertex by its strongest bone
if (q.get("weights") === "1") {
  const si = g.attributes.skinIndex.array as Uint16Array;
  const c = new Float32Array(si.length / 4 * 3);
  for (let i = 0; i < si.length / 4; i++) {
    const h = (si[i * 4] * 0.618034) % 1;
    const col = new Color().setHSL(h, 0.7, 0.55);
    c.set([col.r, col.g, col.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(c, 3));
}
// debug: highlight vertices whose REST position matches ?hl=axis,min,max (e.g. z,0.3,9)
const hl = q.get("hl");
if (hl) {
  const [ax, lo, hi] = hl.split(",");
  const k = ax === "x" ? 0 : ax === "y" ? 1 : 2;
  const rp = new Float32Array(dec(RJ.pos));
  const c = new Float32Array(rp.length);
  for (let i = 0; i < rp.length / 3; i++) {
    const on = rp[i * 3 + k] > Number(lo) && rp[i * 3 + k] < Number(hi);
    c.set(on ? [1, 0.1, 0.1] : [0.75, 0.72, 0.68], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(c, 3));
}
const painted = !!RJ.mat && !g.attributes.color && q.get("clay") !== "1";
if (RJ.mat) g.setAttribute("mat", new BufferAttribute(Float32Array.from(new Uint8Array(dec(RJ.mat))), 1));
const mat = painted ? archerMaterial(RJ.head!, Number(q.get("bump") ?? 0)) : new MeshPhysicalMaterial({ color: 0xb9b1a6, roughness: 0.62, sheen: 0.2, sheenColor: new Color(0x8a7a6a), vertexColors: !!g.attributes.color });
mat.side = DoubleSide;
if (g.attributes.color) mat.color.set(0xffffff);

// the skeleton: rest positions, no rest rotation (the game's convention)
const ARCH = q.get("pose") === "archer";
if (ARCH) for (const b of RJ.bones) b.rest = b.archer;
const bones = RJ.bones.map((b) => { const o = new Bone(); o.name = b.name; return o; });
const BI = Object.fromEntries(RJ.bones.map((b, i) => [b.name, i]));
RJ.bones.forEach((b, i) => {
  const p = b.parent ? RJ.bones[BI[b.parent]].rest : [0, 0, 0];
  bones[i].position.set(b.rest[0] - p[0], b.rest[1] - p[1], b.rest[2] - p[2]);
  if (b.parent) bones[BI[b.parent]].add(bones[i]);
});
const skeleton = new Skeleton(bones);
const mesh = new SkinnedMesh(g, mat);
mesh.add(bones[0]);
mesh.bind(skeleton);
mesh.castShadow = mesh.receiveShadow = true;
mesh.frustumCulled = false;
scene.add(mesh);
const helper = new SkeletonHelper(mesh);
helper.visible = q.get("bones") === "1";
(helper.material as MeshStandardMaterial).depthTest = false;
scene.add(helper);
export { mesh, bones, BI, scene, r as renderer, cam };

const VIEWS: Record<string, [Vector3, Vector3, number]> = {
  front: [new Vector3(0, 1.1, 4.6), new Vector3(0, 0.95, 0), 30],
  three: [new Vector3(2.3, 1.4, 3.8), new Vector3(0, 0.95, 0), 30],
  side: [new Vector3(4.6, 1.1, 0), new Vector3(0, 0.95, 0), 30],
  back: [new Vector3(-0.4, 1.2, -4.6), new Vector3(0, 0.95, 0), 30],
  face: [new Vector3(0.25, 1.62, 0.9), new Vector3(0, 1.55, 0), 30],
  wide: [new Vector3(3.5, 2.2, 6.5), new Vector3(0, 1.0, 0), 35],
};
function view(n: string): void {
  const [p, t, f] = VIEWS[n];
  cam.position.copy(p);
  controls.target.copy(t);
  cam.fov = f;
  cam.updateProjectionMatrix();
  document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.textContent === n));
}
const el = (id: string) => document.getElementById(id)!;
for (const n of Object.keys(VIEWS)) {
  const b = document.createElement("button");
  b.textContent = n;
  b.onclick = () => view(n);
  el("views").append(b);
}
let turn = q.get("turn") === "1";
for (const [label, on, fn] of [
  ["Turntable", turn, (v: boolean) => (turn = v)],
  ["Skeleton", helper.visible, (v: boolean) => (helper.visible = v)],
  ["Wireframe", false, (v: boolean) => (mat.wireframe = v)],
] as [string, boolean, (v: boolean) => void][]) {
  const l = document.createElement("label");
  const i = document.createElement("input");
  i.type = "checkbox";
  i.checked = on;
  i.onchange = () => fn(i.checked);
  l.append(i, label);
  el("shows").append(l);
}
const kindCount = RJ.bones.reduce((a, b) => ({ ...a, [b.kind]: (a[b.kind] ?? 0) + 1 }), {} as Record<string, number>);
el("stats").innerHTML = [
  ["Bones", `${RJ.bones.length} (game: 57)`],
  ["Deforming", String(RJ.bones.filter((b) => b.deform).length)],
  ...Object.entries(kindCount).map(([k, n]) => [`· ${k}`, String(n)]),
  ["Triangles", (g.index!.count / 3).toLocaleString()],
].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("");
function resize(): void {
  r.setSize(innerWidth, innerHeight, false);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
view(q.get("view") ?? "three");
if (q.get("ui") === "0") el("ui").style.display = "none";

let last = performance.now(), frames = 0;
let time = Number(q.get("t") ?? 0);
export const hooks: ((dt: number, t: number) => void)[] = [];

// ── Moves ────────────────────────────────────────────────────────────────────
const moves = await loadMoves();
const pose: Pose = { q: new Map(RJ.bones.map((b) => [b.name, new Quaternion()])), hips: new Vector3(), rootRot: new Quaternion() };
const kinds = Object.fromEntries(RJ.bones.map((b) => [b.name, b.kind]));
const tails: Record<string, Vector3> = {};
for (const b of RJ.bones) {
  const kid = RJ.bones.find((k) => k.parent === b.name);
  if (kid) tails[b.name] = new Vector3(kid.rest[0] - b.rest[0], kid.rest[1] - b.rest[1], kid.rest[2] - b.rest[2]);
}
// the chain ends (no child): extend the last link the same way as its parent's
for (const b of RJ.bones) if (!tails[b.name] && b.parent && ["hair", "cloth"].includes(b.kind) && tails[b.parent]) tails[b.name] = tails[b.parent].clone().multiplyScalar(0.8);
for (const s of ["l", "r"]) tails[`breast_${s}`] = new Vector3(0, -0.02, 0.05);
const springs = new Springs(bones, kinds, tails);
const pelvisRest = bones[BI.pelvis].position.clone();
let cur: Clip | null = null, t0 = 0;
const SOFT = new Set(["hair", "cloth", "soft"]);
function play(c: Clip | null): void {
  cur = c;
  t0 = q.get("still") === "1" ? 0 : time;
  el("clipname").textContent = c ? `${c.name}${c.loop ? " (loop)" : ""} · ${c.dur.toFixed(1)} s` : "Standing (rest pose)";
  document.querySelectorAll("#clips button").forEach((b) => b.classList.toggle("on", b.textContent === c?.name));
}
let lastGroup = "";
for (const c of moves) {
  if (c.group !== lastGroup) {
    const h = document.createElement("div");
    h.textContent = c.group;
    h.style.cssText = "width:100%;color:#9a978f;font-size:11px;margin-top:6px";
    el("clips").append(h);
    lastGroup = c.group;
  }
  const b = document.createElement("button");
  b.textContent = c.name;
  b.onclick = () => play(c);
  el("clips").append(b);
}
const stand = document.createElement("button");
stand.textContent = "Rest pose";
stand.onclick = () => play(null);
el("clips").prepend(stand);
el("stats").insertAdjacentHTML("beforeend", `<div><span>Moves</span><b>${moves.length}</b></div>`);
hooks.push((dt) => {
  for (const [n, qq] of pose.q) if (!SOFT.has(kinds[n])) qq.identity();
  pose.hips.set(0, 0, 0);
  pose.rootRot.identity();
  if (cur) {
    let tt = time - t0;
    if (!cur.loop && tt > cur.dur + 0.8) { t0 = time; tt = 0; }
    cur.sample(tt, pose);
  }
  for (let i = 0; i < bones.length; i++) {
    const n = RJ.bones[i].name;
    if (SOFT.has(kinds[n])) continue;
    bones[i].quaternion.copy(pose.q.get(n)!);
  }
  const pb = bones[BI.pelvis];
  pb.position.copy(pelvisRest).add(pose.hips);
  pb.quaternion.premultiply(pose.rootRot);
  mesh.updateMatrixWorld(true);
  if (q.get("springs") !== "0") springs.step(Math.min(dt, 1 / 30));
});
// opens moving, in her warrior stance (?clip=rest for the still rest pose)
const want = q.get("clip") ?? "Warrior stance";
play(moves.find((m) => m.name.toLowerCase().startsWith(want.toLowerCase())) ?? null);
// detail levels: reload at another one
for (const [n, label] of [["hero", "Lobby (120k)"], ["lod0", "Close (30k)"], ["lod1", "Far (12k)"]]) {
  const b = document.createElement("button");
  b.textContent = label;
  b.classList.toggle("on", n === lod);
  b.onclick = () => { const u = new URL(location.href); u.searchParams.set("lod", n); location.href = u.href; };
  el("lods").append(b);
}

r.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (q.get("still") !== "1") time += dt;
  for (const h of hooks) h(dt, time);
  if (turn) mesh.rotation.y += dt * 0.5;
  controls.update();
  r.render(scene, cam);
  if (++frames === 4) (window as unknown as { __done: boolean }).__done = true;
});
