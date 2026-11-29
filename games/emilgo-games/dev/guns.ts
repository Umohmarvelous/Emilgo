// Dev only (v9, row 13): the six modelled guns (src/world/gunModels.ts) side by side in every rarity's finish,
// lit like the street (sun, sky light, a room environment for the metal). Not in any build.
//
//   /dev/guns.html?tier=2[&kind=rifle]

import { AmbientLight, Color, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, PerspectiveCamera, PMREMGenerator, Quaternion, Scene, Vector3, WebGLRenderer, ACESFilmicToneMapping, SRGBColorSpace } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { GUN_KINDS, type GunKind } from "../src/config";
import { FINISH, realGunGeometry, realGunMaterial } from "../src/world/gunModels";
import type { Tier } from "../src/graphics/tiers";

const q = new URLSearchParams(location.search);
const tier = Number(q.get("tier") ?? 2) as Tier;
const only = q.get("kind") as GunKind | null;
const W = 1600;
const H = 900;
const renderer = new WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
const scene = new Scene();
scene.background = new Color(0x8a9099);
scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new HemisphereLight(0xdfe8ff, 0x5a5040, 0.9), new AmbientLight(0xffffff, 0.15));
const sun = new DirectionalLight(0xfff1dd, 2.6);
sun.position.set(2, 4, 3);
scene.add(sun);
const kinds = only ? [only] : GUN_KINDS;
const cols = Number(q.get("cols") ?? 6);
const mat = realGunMaterial(tier);
const _m = new Matrix4();
const _q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
const yaw = Number(q.get("yaw") ?? -1.15);
kinds.forEach((k, row) => {
  const im = new InstancedMesh(realGunGeometry(k, tier), mat, 6);
  for (let r = 0; r < cols; r++) {
    // A column per rarity (Common → Mythic), a row per gun, turned three-quarters toward the camera.
    const rot = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
    im.setMatrixAt(r, _m.compose(new Vector3(cols === 6 ? -3.4 + r * 1.36 : (r - (cols - 1) / 2) * 1.1, ((kinds.length - 1) / 2) * 0.4 - row * 0.4, 0), rot, new Vector3(1, 1, 1)));
    im.setColorAt(r, new Color(...FINISH[cols === 6 ? r : Number(q.get("rar") ?? 0) + r]));
  }
  scene.add(im);
});
void _q;
const cam = new PerspectiveCamera(only ? 18 : 30, W / H, 0.05, 50);
cam.position.set(0, 0.35, only ? 1.6 : 5.6);
cam.lookAt(0, 0, 0);
renderer.render(scene, cam);
(window as unknown as { __done: boolean }).__done = true;
