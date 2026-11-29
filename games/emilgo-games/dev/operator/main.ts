// Dev only: the operator bake viewer (dev/operator/index.html). Orbit, views, poses, layer toggles,
// wireframe, and the live triangle / bone / draw numbers. ?view=front|side|back|face|hands&pose=..&wire=1
import {
  ACESFilmicToneMapping, Bone, Euler, CanvasTexture, CircleGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Quaternion, Scene, Skeleton, SkeletonHelper,
  SkinnedMesh, SRGBColorSpace, Vector3, WebGLRenderer, type Material,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BONES, PARENT, type BoneName } from "../../src/world/human/skeleton";
import { REST } from "./lib/sdf";
import { MATS, buildForm, merge, type Mat } from "./lib/form";
import { unpackForm } from "./lib/pack";

const q = new URLSearchParams(location.search);
const STEPS: [string, "done" | "now" | ""][] = [
  ["Viewer site", "done"],
  ["Outfit-as-body form (suit, gloves, boots, shaved head)", "done"],
  ["Suit materials: leather, stitching, chevron weave", "now"],
  ["Armour: neck rings, pauldrons, vambraces, belt, flaps", ""],
  ["Head detail, eyes, veil", ""],
  ["Spear and guard pose", ""],
  ["Bake: glb, LODs, budgets", ""],
];

// ── Renderer, scene ──────────────────────────────────────────────────────────
const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
const scene = new Scene();
scene.background = new Color(0x1a1b20);
scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const cam = new PerspectiveCamera(30, 1, 0.02, 50);
const controls = new OrbitControls(cam, canvas);
controls.enableDamping = true;
controls.target.set(0, 0.95, 0);
cam.position.set(0.9, 1.25, 3.4);

const key = new DirectionalLight(0xfff1de, 2.6);
key.position.set(1.6, 3.2, 2.4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = key.shadow.camera.bottom = -1.2;
key.shadow.camera.right = key.shadow.camera.top = 1.2;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.01;
const rim = new DirectionalLight(0xc9d8ff, 2.0);
rim.position.set(-2.0, 2.2, -2.4);
const fill = new HemisphereLight(0xd8e0ff, 0x2a2118, 0.35);
scene.add(key, rim, fill);
const floor = new Mesh(new CircleGeometry(1.6, 64), new MeshStandardMaterial({ color: 0x24252b, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// ── The rig: the game's 57 bones, no rest rotation ──────────────────────────
const bones: Bone[] = BONES.map((n) => {
  const b = new Bone();
  b.name = n;
  return b;
});
BONES.forEach((n, i) => {
  const p = PARENT[n as BoneName];
  const r = REST[n as BoneName];
  if (p) {
    const pr = REST[p];
    bones[i].position.set(r.x - pr.x, r.y - pr.y, r.z - pr.z);
    bones[BONES.indexOf(p)].add(bones[i]);
  } else bones[i].position.set(r.x, r.y, r.z);
});
const skeleton = new Skeleton(bones);
const B = (n: BoneName) => bones[BONES.indexOf(n)];

// ── Materials (placeholders until step 3) ───────────────────────────────────
const MAT: Record<Mat, Material> = {
  suit: new MeshPhysicalMaterial({ color: 0x4a1c1a, roughness: 0.52, sheen: 0.4, sheenColor: new Color(0x8a5040), sheenRoughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.5 }),
  skin: new MeshPhysicalMaterial({ color: 0x5a3426, roughness: 0.48, sheen: 0.25, sheenColor: new Color(0xb07a60), clearcoat: 0.08, clearcoatRoughness: 0.35 }),
  glove: new MeshPhysicalMaterial({ color: 0x1d1a1a, roughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.4 }),
  boot: new MeshPhysicalMaterial({ color: 0x231a16, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.35 }),
  eye: new MeshPhysicalMaterial({ map: eyeTex(), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 }),
};
function eyeTex(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#d9d2c6";
  g.fillRect(0, 0, 256, 256);
  const r = g.createRadialGradient(128, 128, 6, 128, 128, 62);
  r.addColorStop(0, "#050302");
  r.addColorStop(0.32, "#0a0604");
  r.addColorStop(0.36, "#3b2212");
  r.addColorStop(0.85, "#24140a");
  r.addColorStop(1, "#120a06");
  g.fillStyle = r;
  g.beginPath();
  g.arc(128, 128, 62, 0, Math.PI * 2);
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// ── Build ────────────────────────────────────────────────────────────────────
const t0 = performance.now();
let geometry, tris: Record<string, number>;
const baked = q.get("live") === "1" ? null : await fetch(new URL("./out/form.json", import.meta.url).href)
  .then((r) => (r.ok ? r.json() : null))
  .then((j: { bin: string } | null) => (j ? Uint8Array.from(atob(j.bin), (c) => c.charCodeAt(0)).buffer : null))
  .catch(() => null);
if (baked) {
  const u = unpackForm(baked);
  geometry = u.geometry;
  tris = u.meta.tris;
} else {
  ({ geometry, tris } = merge(await buildForm(Number(q.get("q") ?? 1))));
}
const buildMs = performance.now() - t0;
const mesh = new SkinnedMesh(geometry, MATS.map((m) => MAT[m]));
mesh.castShadow = mesh.receiveShadow = true;
mesh.add(bones[0]);
mesh.bind(skeleton);
scene.add(mesh);
const helper = new SkeletonHelper(mesh);
helper.visible = false;
scene.add(helper);

// ── Poses (rotations about the game's conventions: −X swings a limb forward) ─
const POSES: Record<string, Partial<Record<BoneName, [number, number, number]>>> = {
  stand: {},
  guard: {
    upperArmR: [-0.35, 0, 0.12], foreArmR: [-1.25, 0, 0], handR: [0, 0, 0.1],
    upperArmL: [-0.15, 0, -0.05], foreArmL: [-0.5, 0.0, 0],
    thighL: [-0.15, 0, 0.04], shinL: [0.25, 0, 0], footL: [-0.1, 0, 0],
    thighR: [0.12, 0, -0.06], shinR: [0.12, 0, 0],
    spine: [0.04, -0.15, 0], chest: [0.02, -0.1, 0], head: [0.04, 0.22, 0],
  },
  stride: {
    thighL: [-0.55, 0, 0], shinL: [0.6, 0, 0], thighR: [0.35, 0, 0], shinR: [0.25, 0, 0], footR: [-0.2, 0, 0],
    upperArmL: [0.4, 0, -0.05], upperArmR: [-0.45, 0, 0.05], foreArmR: [-0.6, 0, 0], foreArmL: [-0.2, 0, 0],
    spine: [0.06, 0.1, 0], chest: [0, 0.08, 0],
  },
  reach: { upperArmR: [-1.5, 0, 0.1], foreArmR: [-0.2, 0, 0], upperArmL: [0, 0, -1.2], foreArmL: [-0.3, 0, 0], head: [-0.1, 0, 0] },
};
let pose = q.get("pose") ?? "stand";
function applyPose(name: string): void {
  pose = name;
  for (const b of bones) b.quaternion.identity();
  for (const [n, r] of Object.entries(POSES[name] ?? {})) B(n as BoneName).quaternion.setFromEuler(new Euler(r![0], r![1], r![2]));
  document.querySelectorAll("#poses button").forEach((b) => b.classList.toggle("on", b.textContent === name));
}

// ── Views ────────────────────────────────────────────────────────────────────
const VIEWS: Record<string, [Vector3, Vector3, number]> = {
  front: [new Vector3(0, 1.0, 4.2), new Vector3(0, 0.92, 0), 30],
  three: [new Vector3(1.7, 1.3, 3.6), new Vector3(0, 0.92, 0), 30],
  side: [new Vector3(4.2, 1.0, 0), new Vector3(0, 0.92, 0), 30],
  back: [new Vector3(-0.8, 1.2, -4.0), new Vector3(0, 0.92, 0), 30],
  face: [new Vector3(0.22, 1.62, 0.75), new Vector3(0, 1.56, 0), 28],
  torso: [new Vector3(0.5, 1.3, 1.6), new Vector3(0, 1.18, 0), 30],
  hands: [new Vector3(0.75, 0.85, 0.7), new Vector3(0.2, 0.8, 0), 30],
  feet: [new Vector3(0.6, 0.35, 0.9), new Vector3(0, 0.12, 0.05), 30],
};
function view(n: string): void {
  const [p, t, f] = VIEWS[n];
  cam.position.copy(p);
  controls.target.copy(t);
  cam.fov = f;
  cam.updateProjectionMatrix();
  document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.textContent === n));
}

// ── UI ───────────────────────────────────────────────────────────────────────
const el = (id: string) => document.getElementById(id)!;
el("steps").innerHTML = STEPS.map(([s, st]) => `<li class="${st}">${s}</li>`).join("");
for (const n of Object.keys(VIEWS)) {
  const b = document.createElement("button");
  b.textContent = n;
  b.onclick = () => view(n);
  el("views").append(b);
}
for (const n of Object.keys(POSES)) {
  const b = document.createElement("button");
  b.textContent = n;
  b.onclick = () => applyPose(n);
  el("poses").append(b);
}
let turn = q.get("turn") === "1";
const toggles: [string, boolean, (on: boolean) => void][] = [
  ["Turntable", turn, (on) => (turn = on)],
  ["Wireframe", q.get("wire") === "1", (on) => MATS.forEach((m) => ((MAT[m] as MeshStandardMaterial).wireframe = on))],
  ["Skeleton (57 game bones)", q.get("bones") === "1", (on) => (helper.visible = on)],
  ...MATS.map((m) => [`Layer: ${m}`, true, (on: boolean) => (MAT[m].visible = on)] as [string, boolean, (on: boolean) => void]),
];
for (const [label, on, fn] of toggles) {
  const l = document.createElement("label");
  const i = document.createElement("input");
  i.type = "checkbox";
  i.checked = on;
  i.onchange = () => fn(i.checked);
  fn(on);
  l.append(i, label);
  el("shows").append(l);
}
el("toggle").onclick = () => el("ui").classList.toggle("min");

const total = Object.values(tris).reduce((a, b) => a + b, 0);
const byMat = MATS.map((m, i) => [m, geometry.groups.filter((g) => g.materialIndex === i).reduce((a, g) => a + g.count / 3, 0)] as const);
function stats(): void {
  el("stats").innerHTML = [
    ["Triangles", total.toLocaleString()],
    ...byMat.map(([m, n]) => [`· ${m}`, n.toLocaleString()]),
    ["Vertices", (geometry.attributes.position.count).toLocaleString()],
    ["Bones", String(bones.length)],
    ["Draw calls", String(renderer.info.render.calls)],
    [baked ? "Load" : "Build", `${buildMs.toFixed(0)} ms`],
  ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("");
}

// ── Loop ─────────────────────────────────────────────────────────────────────
function resize(): void {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
view(q.get("view") ?? "three");
applyPose(pose);
let last = performance.now(), frames = 0;
const spin = new Quaternion();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (turn) mesh.quaternion.multiply(spin.setFromAxisAngle(new Vector3(0, 1, 0), dt * 0.5));
  controls.update();
  renderer.render(scene, cam);
  if (++frames % 30 === 1) stats();
  if (frames === 3) (window as unknown as { __done: boolean }).__done = true;
});
