// Dev only: the owner's rigged "Jungle Beaded Warrior" (tools/operator/jbw.ts → out/jbw-rig.glb): the
// rigger's skeleton and walk clips untouched, plus the dynamics and paint (src/world/human/jbwDyn.ts, jbwPaint.ts).
//   ?clip=Walk|Walk_2|Walk_Backwards|rest &view= &dyn=0 &chains=1 &bones=1 &turn=1 &clay=1 &ui=0 &still=1 &hair=0
import {
  ACESFilmicToneMapping, AnimationMixer, CircleGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Matrix4,
  Mesh, MeshDepthMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator,
  RGBADepthPacking, Scene, SkeletonHelper, SkinnedMesh, SRGBColorSpace, Vector3, WebGLRenderer, type AnimationAction,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { JbwDynamics } from "../../src/world/human/jbwDyn";
import { jbwPaint, WAYS } from "../../src/world/human/jbwPaint";
import { KIT_BONE, kitMaterial, loadKit } from "../../src/world/human/kit";
import { KIT, KIT_DEFAULT, RARITY_COLOUR, rankName, type KitSlot } from "../../src/shop/kit";

interface JbwData {
  ground: number; gameScale: number; labels: string[]; joints: string[]; ibm: number[];
  capsules: [string, string, number][];
  chains: ConstructorParameters<typeof JbwDynamics>[0]["chains"];
  particles: ConstructorParameters<typeof JbwDynamics>[0]["particles"];
}

const q = new URLSearchParams(location.search);
const el = (id: string) => document.getElementById(id)!;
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

// the file (on the published site it is base64 JSON: the host serves no binaries)
const url = new URL("./out/jbw-rig.glb", import.meta.url).href;
el("clipname").textContent = "Loading…";
const res = await fetch(url);
const bin = url.endsWith(".json") ? Uint8Array.from(atob((await res.json()).b64), (ch) => ch.charCodeAt(0)).buffer : await res.arrayBuffer();
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bin, "");
const D = gltf.userData.jbw as JbwData;
const her = new Group();
her.position.y = D.ground; // the file's ground is at y −0.95
her.add(gltf.scene);
scene.add(her);
let mesh!: SkinnedMesh;
gltf.scene.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh; });
mesh.castShadow = mesh.receiveShadow = true;
mesh.frustumCulled = false;
her.updateMatrixWorld(true);

// her own joints skin her here (the game binds her to its skeleton instead: tools/operator/jbw-game.ts)
const ibm = D.joints.map((_, j) => new Matrix4().fromArray(D.ibm, j * 16));
const dyn = new JbwDynamics(D, {
  bone: (j) => mesh.skeleton.bones[j].matrixWorld, ibm: (j) => ibm[j], world: () => mesh.matrixWorld, bind: () => mesh.bindMatrix,
  index: (n) => D.joints.indexOf(n),
});
dyn.enabled = q.get("dyn") !== "0";
// the file's IBMs absorb the position quantization: Q = IBM_orig⁻¹ · IBM_file
const rest = new Matrix4().makeTranslation(0, D.ground, 0).multiply(ibm[0].clone().invert().multiply(mesh.skeleton.boneInverses[0]));
const clay = q.get("clay") === "1";
const { mat: paint, hook, hair, spear, way, mann } = jbwPaint(rest);
hair.value = q.get("hair") === "0" ? 0 : 1;
const mat = clay ? new MeshPhysicalMaterial({ color: 0xb9b1a6, roughness: 0.62, sheen: 0.2, sheenColor: new Color(0x8a7a6a) }) : paint;
mat.side = DoubleSide;
dyn.patch(mat, clay ? undefined : hook);
mesh.material = mat;
const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
dyn.patch(depth);
mesh.customDepthMaterial = depth;
scene.add(dyn.lines);
dyn.lines.visible = q.get("chains") === "1";
const helper = new SkeletonHelper(mesh);
helper.visible = q.get("bones") === "1";
(helper.material as MeshStandardMaterial).depthTest = false;
scene.add(helper);

// clips
const mixer = new AnimationMixer(gltf.scene);
let action: AnimationAction | null = null;
function play(name: string | null): void {
  action?.stop();
  action = null;
  if (name) { const c = gltf.animations.find((a) => a.name === name); if (c) { action = mixer.clipAction(c); action.reset().play(); } }
  else mesh.skeleton.pose();
  el("clipname").textContent = action ? `${name} · ${action.getClip().duration.toFixed(2)} s (loop)` : "Rest pose";
  document.querySelectorAll("#clips button").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.clip === (name ?? "")));
}
for (const [label, name] of [["Rest", ""], ...gltf.animations.map((a) => [a.name.replace(/_/g, " "), a.name])]) {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.clip = name;
  b.onclick = () => play(name || null);
  el("clips").append(b);
}

const VIEWS: Record<string, [Vector3, Vector3, number]> = {
  front: [new Vector3(0, 1.1, 4.6), new Vector3(0, 0.95, 0), 30],
  three: [new Vector3(2.3, 1.4, 3.8), new Vector3(0, 0.95, 0), 30],
  right: [new Vector3(-2.6, 1.3, 3.4), new Vector3(0, 0.95, 0), 30],
  side: [new Vector3(4.6, 1.1, 0), new Vector3(0, 0.95, 0), 30],
  back: [new Vector3(-0.4, 1.2, -4.6), new Vector3(0, 0.95, 0), 30],
  head: [new Vector3(-0.9, 1.75, 1.2), new Vector3(-0.05, 1.65, 0), 30],
  waist: [new Vector3(0.9, 0.95, 1.5), new Vector3(0, 0.8, 0), 30],
  face: [new Vector3(0.25, 1.7, 0.9), new Vector3(0, 1.66, 0), 30],
  nape: [new Vector3(-0.7, 1.9, -1.0), new Vector3(-0.04, 1.62, 0), 30],
  crown: [new Vector3(0.5, 2.6, -0.6), new Vector3(0, 1.75, 0.03), 30],
  wrist: [new Vector3(0.9, 1.15, 1.0), new Vector3(0.24, 0.98, 0.1), 30],
};
function view(n: string): void {
  const [p, t, f] = VIEWS[n];
  cam.position.copy(p);
  controls.target.copy(t);
  cam.fov = f;
  cam.updateProjectionMatrix();
  document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.textContent === n));
}
for (const n of Object.keys(VIEWS)) {
  const b = document.createElement("button");
  b.textContent = n;
  b.onclick = () => view(n);
  el("views").append(b);
}
let turn = q.get("turn") === "1";
for (const [label, on, fn] of [
  ["Dynamics (off = the rigger's original only)", dyn.enabled, (v: boolean) => { dyn.enabled = v; dyn.reset(); }],
  ["Default hair (dread and cuff)", hair.value > 0, (v: boolean) => (hair.value = v ? 1 : 0)],
  ["Show chains", dyn.lines.visible, (v: boolean) => (dyn.lines.visible = v)],
  ["Skeleton", helper.visible, (v: boolean) => (helper.visible = v)],
  ["Wireframe", false, (v: boolean) => (mat.wireframe = v)],
  ["Turntable", turn, (v: boolean) => (turn = v)],
] as [string, boolean, (v: boolean) => void][]) {
  const l = document.createElement("label");
  const i = document.createElement("input");
  i.type = "checkbox";
  i.checked = on;
  i.onchange = () => fn(i.checked);
  l.append(i, label);
  el("shows").append(l);
}
const dynVerts = (() => { const w = mesh.geometry.getAttribute("_dynw"); let n = 0; for (let i = 0; i < w.count; i++) if (w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) > 0) n++; return n; })();
const deform = (() => { const s = new Set<number>(); const j = mesh.geometry.getAttribute("skinIndex"), w = mesh.geometry.getAttribute("skinWeight"); for (let i = 0; i < j.count; i++) for (let k = 0; k < 4; k++) if (w.getComponent(i, k) > 0) s.add(j.getComponent(i, k)); return s.size; })();
el("stats").innerHTML = [
  ["Triangles", (mesh.geometry.index!.count / 3).toLocaleString()],
  ["Body joints", `${D.joints.length} (${deform} deforming)`],
  ["Clips", String(gltf.animations.length)],
  ["Dynamic chains", String(D.chains.length)],
  ["Dynamic links", String(dyn.np - D.chains.length)],
  ["Moving vertices", dynVerts.toLocaleString()],
  ["File", `${(bin.byteLength / 1e6).toFixed(1)} MB`],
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
const want = q.get("clip") ?? "Walk";
play(want === "rest" ? null : want);
if (action && q.get("t")) mixer.setTime(Number(q.get("t")));

let last = performance.now(), frames = 0;
const still = q.get("still") === "1";
r.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!still) mixer.update(dt);
  if (turn) her.rotation.y += dt * 0.5;
  her.updateMatrixWorld(true);
  dyn.step(still ? 0 : dt);
  controls.update();
  r.render(scene, cam);
  if (++frames === 4) (window as unknown as { __done: boolean }).__done = true;
});
// the kit (src/shop/kit.ts): its items are in the game's frame (ground frame × gameScale); each hangs off her
// head or upper back: bone-local = IBM · T(0, −0.95, 0) · S(1 / gameScale)
const worn: Record<"hair" | "face" | "back", Mesh[]> = { hair: [], face: [], back: [] };
const JOINT = { head: "head", chest: "spine_03" } as const;
async function wear(slot: KitSlot, id: string): Promise<void> {
  if (slot === "skin") { way.value = Math.max(0, WAYS.indexOf(id as (typeof WAYS)[number])); return; }
  if (slot === "flair") return;
  if (slot === "hair") hair.value = id === KIT_DEFAULT.hair ? 1 : 0;
  if (slot === "face") { const cover = !!KIT.find((k) => k.id === id)?.coversHair; hair.value = cover ? 0 : worn.hair.length ? 0 : 1; for (const m of worn.hair) m.visible = !cover; }
  if (slot === "back") spear.value = id === KIT_DEFAULT.back ? 1 : 0;
  for (const m of worn[slot]) m.removeFromParent();
  worn[slot] = [];
  if (id === KIT_DEFAULT[slot]) return;
  const parts = await loadKit(id);
  if (!parts) return;
  const j = D.joints.indexOf(JOINT[KIT_BONE[slot]]), bone = mesh.skeleton.bones.find((b) => b.name === D.joints[j])!;
  const local = ibm[j].clone().multiply(new Matrix4().makeTranslation(0, -D.ground, 0)).multiply(new Matrix4().makeScale(1 / D.gameScale, 1 / D.gameScale, 1 / D.gameScale));
  for (const p of parts) {
    const g = p.geometry.clone(); g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight");
    const m = new Mesh(g, kitMaterial(p, 2));
    m.matrixAutoUpdate = false; m.matrix.copy(local); m.castShadow = true;
    bone.add(m);
    worn[slot].push(m);
  }
}
{
  const box = el("kit");
  const pick: Record<string, string> = { ...KIT_DEFAULT };
  for (const slot of ["hair", "face", "back", "skin"] as KitSlot[]) {
    const row = document.createElement("div");
    row.className = "kit-row";
    for (const it of KIT.filter((k) => k.slot === slot)) {
      const b = document.createElement("button");
      b.textContent = it.name;
      b.title = `${it.rarity}${it.cp ? ` · ${it.cp} CP` : it.rank ? ` · reward at ${rankName(it.rank)}` : " · free"} — ${it.blurb}`;
      b.style.borderColor = RARITY_COLOUR[it.rarity];
      b.dataset.id = it.id;
      b.onclick = () => { pick[slot] = it.id; void wear(slot, it.id); row.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); };
      if (it.id === KIT_DEFAULT[slot]) b.classList.add("on");
      row.append(b);
    }
    box.append(row);
  }
  const l = document.createElement("label"), i = document.createElement("input");
  i.type = "checkbox";
  i.onchange = () => { mann.value = i.checked ? 1 : 0; for (const s of Object.values(worn)) for (const m of s) m.visible = !i.checked; };
  l.append(i, "Mannequin (other players in the lobby rooms)");
  box.append(l);
  for (const [k, v] of new URLSearchParams(location.search)) if (k === "wear") for (const id of v.split(",")) { const it = KIT.find((x) => x.id === id); if (it) void wear(it.slot, id); }
  if (q.get("mann") === "1") i.click();
}
export { dyn, mesh, mixer, play, scene, cam, r as renderer, her };
// dev: for headless checks
(window as unknown as { __jbw: unknown }).__jbw = { dyn, mesh, mixer, renderer: r, scene, cam };
