// Dev only (v9, row 16): the stalkers (src/world/stalkersView.ts) up close: three of them weaving, one latched on a
// stand-in body with its thread, lit like the street. Not in any build.
//
//   /dev/stalkers.html?tier=2[&t=3]

import { ACESFilmicToneMapping, AmbientLight, BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import type { Sound } from "../src/audio/sound";
import type { Match } from "../src/game/core/match";
import { STALKERS, stalkerAt, type Stalker } from "../src/game/modules/stalkers";
import { StalkersView } from "../src/world/stalkersView";

const q = new URLSearchParams(location.search);
const tier = Number(q.get("tier") ?? 2);
const W = 1600;
const H = 900;
const renderer = new WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
const scene = new Scene();
scene.background = new Color(0x9aa3ad);
scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new HemisphereLight(0xdfe8ff, 0x5a5040, 0.9), new AmbientLight(0xffffff, 0.15));
const sun = new DirectionalLight(0xfff1dd, 2.6);
sun.position.set(2, 4, 3);
scene.add(sun);
const ground = new Mesh(new BoxGeometry(20, 0.1, 20), new MeshStandardMaterial({ color: 0x6b5a48, roughness: 1 }));
ground.position.y = -0.05;
scene.add(ground);
// The one they hunt: a stand-in body behind the camera's right.
const body = new Mesh(new BoxGeometry(0.5, 1.75, 0.3), new MeshStandardMaterial({ color: 0x333333 }));
body.position.set(1.6, 0.875, 2.2);
scene.add(body);

const quiet = new Proxy({}, { get: () => () => {} }) as unknown as Sound;
const mk = (index: number, ax: number, az: number, seed: number, latched: boolean): Stalker => ({ index, tg: 0, ax, az, ah: 0, born: 0, seed, alive: true, hp: STALKERS.hp, latched, shotAt: 0, owed: 0, goneAt: -1 });
const list = [mk(0, -1.1, 0, 0.1, false), mk(1, 0.4, -0.6, 0.45, true), mk(2, 1.8, 0.3, 0.8, false)];
const mod = { list, live: list };
const t = Number(q.get("t") ?? 3);
const me = { x: body.position.x, z: body.position.z, h: 0, y: 0, status: "alive" as const, id: "me" };
const m = { module: () => mod, contestants: [me], elapsed: t } as unknown as Match;
const view = new StalkersView({ sound: quiet, tier, me: 1 });
scene.add(view.group);
const cam = new PerspectiveCamera(32, W / H, 0.05, 80);
const close = q.has("close");
cam.position.set(close ? 0.1 : 0.2, close ? 1.8 : 1.5, close ? 2.2 : 4.2);
cam.lookAt(close ? new Vector3(-0.6, 1.45, 0.3) : new Vector3(0.3, 1.2, 0));
view.update(1 / 60, m, cam);
(window as unknown as { __pos: unknown }).__pos = list.map((s) => JSON.stringify(stalkerAt(s, t, { x: 0, y: 0, z: 0 })));
renderer.render(scene, cam);
(window as unknown as { __done: boolean }).__done = true;
