// Dev only: the owner's Sketchfab operator after the cut (tools/operator/archer.ts), in clay.
// ?lod=hero|lod0|lod1&view=front|three|side|back|face&mask=1 (red: what was removed; dev only)
import {
  ACESFilmicToneMapping, DoubleSide, BufferAttribute, BufferGeometry, CircleGeometry, Color, DirectionalLight, HemisphereLight, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Raycaster, Scene, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer,
} from "three";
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
Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 2.2, bottom: -0.2 });
key.shadow.bias = -0.0004;
const rim = new DirectionalLight(0xc9d8ff, 1.6);
rim.position.set(-2, 2.2, -2.4);
scene.add(key, rim, new HemisphereLight(0xd8e0ff, 0x2a2118, 0.35));
const floor = new Mesh(new CircleGeometry(1.4, 64), new MeshStandardMaterial({ color: 0x24252b, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const cam = new PerspectiveCamera(30, 1, 0.02, 50);
const controls = new OrbitControls(cam, canvas);
controls.enableDamping = true;

const FILES: Record<string, string> = {
  hero: new URL("./out/archer-hero.json", import.meta.url).href,
  lod0: new URL("./out/archer-lod0.json", import.meta.url).href,
  lod1: new URL("./out/archer-lod1.json", import.meta.url).href,
};
const NOTE: Record<string, string> = { hero: "lobby", lod0: "in game, near", lod1: "in game, far" };
const dec = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer;
const clay = new MeshPhysicalMaterial({ color: 0xb9b1a6, roughness: 0.62, sheen: 0.2, sheenColor: new Color(0x8a7a6a), side: DoubleSide });
let mesh: Mesh | null = null;
let lod = q.get("lod") ?? "hero";
async function load(n: string): Promise<void> {
  const j = await fetch(FILES[n]).then((x) => x.json());
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(dec(j.pos)), 3));
  const n8 = new Int8Array(dec(j.nrm));
  g.setAttribute("normal", new BufferAttribute(Float32Array.from(n8, (x) => x / 127), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(dec(j.idx)), 1));
  if (mesh) {
    mesh.geometry.dispose();
    mesh.geometry = g;
  } else {
    mesh = new Mesh(g, clay);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
  lod = n;
  document.querySelectorAll("#lods button").forEach((b) => b.classList.toggle("on", b.textContent === n));
  stats();
}
const VIEWS: Record<string, [Vector3, Vector3, number]> = {
  front: [new Vector3(0, 1.05, 4.4), new Vector3(0, 0.95, 0), 30],
  three: [new Vector3(2.2, 1.3, 3.6), new Vector3(0, 0.95, 0), 30],
  side: [new Vector3(4.4, 1.05, 0), new Vector3(0, 0.95, 0), 30],
  back: [new Vector3(0, 1.1, -4.4), new Vector3(0, 0.95, 0), 30],
  face: [new Vector3(0.25, 1.68, 0.85), new Vector3(-0.02, 1.62, 0.05), 30],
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
for (const n of Object.keys(FILES)) {
  const b = document.createElement("button");
  b.textContent = n;
  b.title = NOTE[n];
  b.onclick = () => void load(n);
  el("lods").append(b);
}
for (const n of Object.keys(VIEWS)) {
  const b = document.createElement("button");
  b.textContent = n;
  b.onclick = () => view(n);
  el("views").append(b);
}
let turn = q.get("turn") === "1";
for (const [label, on, fn] of [
  ["Turntable", turn, (v: boolean) => (turn = v)],
  ["Wireframe", false, (v: boolean) => (clay.wireframe = v)],
] as [string, boolean, (v: boolean) => void][]) {
  const l = document.createElement("label");
  const i = document.createElement("input");
  i.type = "checkbox";
  i.checked = on;
  i.onchange = () => fn(i.checked);
  l.append(i, label);
  el("shows").append(l);
}
function stats(): void {
  if (!mesh) return;
  el("stats").innerHTML = [
    ["Detail level", `${lod} (${NOTE[lod]})`],
    ["Triangles", (mesh.geometry.index!.count / 3).toLocaleString()],
    ["Vertices", mesh.geometry.attributes.position.count.toLocaleString()],
    ["Original on Sketchfab", "1,189,844"],
    ["Removed (bow, arrows…)", "135,708"],
    ["Clean full mesh", "1,054,136"],
    ["Draw calls", String(r.info.render.calls)],
  ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("");
}
function resize(): void {
  r.setSize(innerWidth, innerHeight, false);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
view(q.get("view") ?? "three");
await load(lod);
const rc = new Raycaster();
(window as unknown as { pick: (p: number[][]) => string }).pick = (pts) =>
  pts.map(([x, y]) => {
    rc.setFromCamera(new Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), cam);
    const h = mesh ? rc.intersectObject(mesh)[0] : null;
    return h ? h.point.toArray().map((v) => v.toFixed(3)).join(",") : "-";
  }).join("\n");
let frames = 0, last = performance.now();
r.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (turn && mesh) mesh.rotation.y += dt * 0.5;
  controls.update();
  r.render(scene, cam);
  if (++frames % 30 === 1) stats();
  if (frames === 3) (window as unknown as { __done: boolean }).__done = true;
});
