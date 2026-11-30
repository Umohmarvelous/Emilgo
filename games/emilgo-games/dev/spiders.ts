// Dev only (v10 row 6): the three spider models side by side, each in its clips, from ?view=side|top|front, so their
// turn (FIX in world/spidersView.ts) and their size can be checked. ?clip=N picks each model's Nth clip.
import { AmbientLight, ArrowHelper, AnimationMixer, Box3, DirectionalLight, GridHelper, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { africaRig } from "../src/assets/africa";
import { initKtx2 } from "../src/assets/ktx";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("c") as HTMLCanvasElement;
const r = new WebGLRenderer({ canvas, antialias: true });
r.setSize(innerWidth, innerHeight);
initKtx2(r);
const scene = new Scene();
scene.add(new AmbientLight(0xffffff, 1.2), new DirectionalLight(0xffffff, 2).translateX(3).translateY(6).translateZ(4));
scene.add(new GridHelper(10, 20, 0x553311, 0x775533));
const cam = new PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 100);
const view = q.get("view") ?? "side";
if (view === "top") cam.position.set(0, q.get("only") ? 3 : 7, 0.01);
else if (view === "front") cam.position.set(0, 1.2, 6);
else cam.position.set(6, 1.2, 0);
cam.lookAt(0, 0.3, 0);
const mixers: AnimationMixer[] = [];
const info: string[] = [];
const ids = q.get("only") ? [q.get("only")!] : ["spider", "runner", "brood"];
const clipN = Number(q.get("clip") ?? 0);
await Promise.all(
  ids.map(async (id, i) => {
    const rig = await africaRig(id, 1);
    if (!rig) return info.push(`${id}: none`);
    const m = clone(rig.scene);
    m.position.z = ids.length > 1 ? (i - 1) * 2.6 : 0;
    // An arrow along +z (the way the game faces it).
    scene.add(new ArrowHelper(new Vector3(0, 0, 1), new Vector3(0, 0.05, 0), 1.6, 0xff2020));
    if (view === "front") m.position.set((i - 1) * 2.6, 0, 0);
    scene.add(m);
    const b = new Box3().setFromObject(m);
    const s = b.getSize(new Vector3());
    info.push(`${id}: ${s.x.toFixed(2)} × ${s.y.toFixed(2)} × ${s.z.toFixed(2)}  clips: ${rig.clips.map((c, k) => `${k}:${c.name}`).join(" ")}`);
    const mx = new AnimationMixer(m);
    const c = rig.clips[Math.min(clipN, rig.clips.length - 1)];
    if (c) mx.clipAction(c).play();
    mixers.push(mx);
  }),
);
(document.getElementById("info") as HTMLElement).textContent = info.join("\n");
let last = performance.now();
r.setAnimationLoop(() => {
  const now = performance.now();
  for (const m of mixers) m.update((now - last) / 1000);
  last = now;
  r.render(scene, cam);
});
