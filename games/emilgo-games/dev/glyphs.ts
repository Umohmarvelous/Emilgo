// Dev only (v10 row 2): the game's own glyph system on a sand floor. Not in any build.
//   /dev/glyphs.html?tier=0|1|2&k=1..4|arrows   (k: cast that one at load, for screenshots)
import { Color, FogExp2, HemisphereLight, Mesh, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";

import type { Tier } from "../src/graphics/tiers";
import { Glyphs, type GlyphKind } from "../src/world/glyphs";

const q = new URLSearchParams(location.search);
const tier = Number(q.get("tier") ?? 2) as Tier;
const canvas = document.getElementById("c") as HTMLCanvasElement;
const R = new WebGLRenderer({ canvas, antialias: true });
R.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new Scene();
scene.background = new Color(0x07080b);
scene.fog = new FogExp2(0x07080b, 0.02);
scene.add(new HemisphereLight(0x556677, 0x221508, 0.6));
const hill = (x: number, z: number) => 0.4 * Math.sin(x * 0.25) * Math.cos(z * 0.2);
const g = new PlaneGeometry(80, 80, 80, 80).rotateX(-Math.PI / 2);
const p = g.attributes.position;
for (let i = 0; i < p.count; i++) p.setY(i, hill(p.getX(i), p.getZ(i)));
g.computeVertexNormals();
scene.add(new Mesh(g, new MeshLambertMaterial({ color: 0x5a4028 })));
const glyphs = new Glyphs(tier, hill);
scene.add(glyphs.group);
const cam = new PerspectiveCamera(50, 1, 0.1, 300);
cam.position.set(0, 4.5, 8.5);
cam.lookAt(0, 0.4, 0);
let arrows = false;
const cast = (k: string) => {
  if (k === "arrows") arrows = !arrows;
  else glyphs.cast(Number(k) as GlyphKind, 0, hill(0, 0), 0);
};
const ui = document.getElementById("ui")!;
for (const [k, n] of [["1", "Mandala"], ["2", "Celestial"], ["3", "Ancestral"], ["4", "Shatter"], ["arrows", "Arrows"]]) {
  const b = document.createElement("button");
  b.textContent = n;
  b.onclick = () => cast(k);
  ui.appendChild(b);
}
if (q.get("k")) cast(q.get("k")!);
let last = performance.now();
const me = { x: -1, z: 3 };
const to = { x: -20, z: -30 };
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * R.getPixelRatio())) { R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  glyphs.arrows(arrows ? me : null, to);
  glyphs.update(dt);
  R.render(scene, cam);
  (window as unknown as { __glyphs: number }).__glyphs = glyphs.count;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
