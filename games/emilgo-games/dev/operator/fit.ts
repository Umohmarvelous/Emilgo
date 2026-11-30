// Dev only: orthographic measuring views of the archer mesh with a 5 cm grid (metres labelled), and
// an overlay of the rig's joints (rig/joints.json) — for placing the skeleton.  ?view=front|side|top&x0=&x1=&y0=&y1=
import { readRig } from "./lib/rigpack";
import { Plane, Vector3, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, WebGLRenderer, DoubleSide } from "three";
const q = new URLSearchParams(location.search);
const view = q.get("view") ?? "front";
const W = Number(q.get("w") ?? 1000), H = Number(q.get("h") ?? 1400);
const [x0, x1, y0, y1] = ["x0", "x1", "y0", "y1"].map((k, i) => Number(q.get(k) ?? [-0.75, 0.75, -0.05, 2.05][i]));
const c = document.getElementById("c") as HTMLCanvasElement;
const r = new WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
r.setSize(W, H);
const s = new Scene();
s.background = new Color(0x1a1b20);
s.add(new AmbientLight(0xffffff, 0.5));
const d = new DirectionalLight(0xffffff, 2.2);
s.add(d);
const dec = (b: string) => Uint8Array.from(atob(b), (ch) => ch.charCodeAt(0)).buffer;
const rigLod = q.get("rig");
const j = await fetch(rigLod ? `./out/archer-rig-${rigLod}.json?t=${Date.now()}` : `./out/${q.get("f") ?? "archer-hero.json"}?t=${Date.now()}`).then((x) => x.json());
const g = new BufferGeometry();
if (rigLod) {
  // the rig in the sculpted pose; ?cls=1 colours what the rig made of each vertex: hair blue, cloth red,
  // the rest by its strongest bone; ?bone=name lights one bone's weight
  const RM = await readRig(j);
  g.setAttribute("position", new BufferAttribute(q.get("pose") === "rest" ? RM.rest : RM.archer, 3));
  // ?hide=1 drops the hair and cloth, to see the body under them
  const hide = q.get("hide") === "1";
  g.setIndex(new BufferAttribute(hide ? RM.index.filter((_, k, a) => { const t = k - (k % 3); return ![a[t], a[t + 1], a[t + 2]].some((v) => RM.hair[v] || RM.cloth[v]); }) : RM.index, 1));
  const n = RM.archer.length / 3, col = new Float32Array(n * 3), C = new Color();
  const bi = q.get("bone") ? (j.bones as { name: string }[]).findIndex((b) => b.name === q.get("bone")) : -1;
  for (let i = 0; i < n; i++) {
    if (bi >= 0) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (RM.skinIndex[i * 4 + k] === bi) w += RM.skinWeight[i * 4 + k];
      C.setRGB(0.55 + w * 0.45, 0.55 - w * 0.4, 0.55 - w * 0.45);
    } else if (q.get("cls") === "4") { // the sculpt's parts
      C.setHex([0xa0705a, 0xf0c8a8, 0x2b2b8b, 0xffd700, 0xff2d55, 0x34c759, 0xff9500, 0x8b0000, 0xe8e0c8, 0x0a84ff, 0xaf52de, 0xffffff, 0x556b2f, 0x9aa5b1, 0x000000, 0x00c7be][RM.mat[i] % 16]);
    } else if (q.get("cls") === "3") { // dev: the faces the pose stretched (cut), red
      if (RM.mark[i]) C.setRGB(1, 0.1, 0.1); else C.setRGB(0.72, 0.69, 0.65);
    } else if (q.get("cls") === "2") {
      C.setHSL((RM.skinIndex[i * 4] * 0.618034) % 1, 0.75, 0.55);
    } else if (q.get("cls") === "1") {
      if (RM.hair[i]) C.setRGB(0.25, 0.45, 1);
      else if (RM.cloth[i]) C.setRGB(1, 0.3, 0.25);
      else C.setHSL((RM.skinIndex[i * 4] * 0.618034) % 1, 0.45, 0.62);
    } else C.setRGB(0.72, 0.69, 0.65);
    col.set([C.r, C.g, C.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(col, 3));
} else {
  g.setAttribute("position", new BufferAttribute(new Float32Array(dec(j.pos)), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(dec(j.idx)), 1));
  if (j.lab) {
    // the parts (tools/operator/seg.ts): one colour each, unreached black
    const lab = new Uint8Array(dec(j.lab)), col = new Float32Array(lab.length * 3), C = new Color();
    const PAL = [0xa0705a, 0xf0c8a8, 0x2b2b8b, 0xffd700, 0xff2d55, 0x34c759, 0xff9500, 0x8b0000, 0xe8e0c8, 0x0a84ff, 0xaf52de, 0xffffff, 0x556b2f, 0x9aa5b1, 0x000000, 0x00c7be, 0x7fff00, 0xff00ff, 0x00ffff, 0x804000];
    // ?only=a,b: just those parts in colour, the rest grey
    const only = q.get("only")?.split(",").map((x) => (j.labels as string[]).indexOf(x));
    for (let i = 0; i < lab.length; i++) { if (only && !only.includes(lab[i])) C.setRGB(0.3, 0.3, 0.32); else if (lab[i] === 255) C.setRGB(0, 0, 0); else C.setHex(PAL[lab[i] % PAL.length]); col.set([C.r, C.g, C.b], i * 3); }
    g.setAttribute("color", new BufferAttribute(col, 3));
  }
}
g.computeVertexNormals();
s.add(new Mesh(g, new MeshStandardMaterial({ color: rigLod || j.lab ? 0xffffff : 0xb8b0a6, vertexColors: !!rigLod || !!j.lab, roughness: 0.7, side: DoubleSide })));
const yo = Number(q.get("yo") ?? 0);
if (yo) g.translate(0, yo, 0);
if (j.cut && q.get("mask") === "1") {
  const c2 = new BufferGeometry();
  c2.setAttribute("position", new BufferAttribute(new Float32Array(dec(j.cut.pos)), 3));
  c2.setIndex(new BufferAttribute(new Uint32Array(dec(j.cut.idx)), 1));
  c2.translate(0, yo, 0);
  c2.computeVertexNormals();
  s.add(new Mesh(c2, new MeshStandardMaterial({ color: 0xff2020, emissive: 0x500000, side: DoubleSide })));
}
// ?slice=axis,value,half : keep only a thin slab (y slab seen from the top, x from the front... any view)
const sl = q.get("slice");
if (sl) {
  const [ax, v, h] = sl.split(",");
  const n = ax === "x" ? [1, 0, 0] : ax === "z" ? [0, 0, 1] : [0, 1, 0];
  r.localClippingEnabled = true;
  r.clippingPlanes = [new Plane(new Vector3(n[0], n[1], n[2]), -(Number(v) - Number(h))), new Plane(new Vector3(-n[0], -n[1], -n[2]), Number(v) + Number(h))];
}
const cam = new OrthographicCamera(x0, x1, y1, y0, -10, 10);
if (view === "front") { cam.position.set(0, 0, 5); d.position.set(0.5, 1, 2); }
if (view === "side") { cam.position.set(5, 0, 0); d.position.set(2, 1, 0.5); }   // screen x = -z (her front to the left)
if (view === "back") { cam.position.set(0, 0, -5); d.position.set(-0.5, 1, -2); }
if (view === "rside") { cam.position.set(-5, 0, 0); d.position.set(-2, 1, 0.5); } // screen x = z (her front to the right)
if (view === "top") { cam.position.set(0, 5, 0); cam.up.set(0, 0, -1); d.position.set(0.3, 2, 0.3); }
if (view === "bottom") { cam.position.set(0, -5, 0); cam.up.set(0, 0, 1); d.position.set(0.3, -2, 0.3); }
cam.lookAt(cam.position.x === 0 && cam.position.z === 0 ? 0 : 0, 0, 0);
if (view === "top") cam.lookAt(0, 0, 0);
cam.updateProjectionMatrix();
r.render(s, cam);
// grid + joints overlay on a 2D canvas on top
const o = document.createElement("canvas");
o.width = W; o.height = H;
Object.assign(o.style, { position: "fixed", left: "0", top: "0" });
document.body.append(o);
const ctx = o.getContext("2d")!;
const sx = (u: number) => ((u - x0) / (x1 - x0)) * W, sy = (v: number) => ((y1 - v) / (y1 - y0)) * H;
ctx.font = "11px monospace";
for (let u = Math.ceil(x0 * 20) / 20; u <= x1; u += 0.05) {
  const major = Math.abs(Math.round(u * 10) - u * 10) < 1e-6;
  ctx.strokeStyle = major ? "rgba(255,200,80,0.35)" : "rgba(255,255,255,0.08)";
  ctx.beginPath(); ctx.moveTo(sx(u), 0); ctx.lineTo(sx(u), H); ctx.stroke();
  if (major) { ctx.fillStyle = "#ffc850"; ctx.fillText(u.toFixed(1), sx(u) + 2, 12); }
}
for (let v = Math.ceil(y0 * 20) / 20; v <= y1; v += 0.05) {
  const major = Math.abs(Math.round(v * 10) - v * 10) < 1e-6;
  ctx.strokeStyle = major ? "rgba(255,200,80,0.35)" : "rgba(255,255,255,0.08)";
  ctx.beginPath(); ctx.moveTo(0, sy(v)); ctx.lineTo(W, sy(v)); ctx.stroke();
  if (major) { ctx.fillStyle = "#ffc850"; ctx.fillText(v.toFixed(1), 2, sy(v) - 2); }
}
ctx.fillStyle = "#fff";
ctx.fillText(`${view}: screen x = ${view === "front" ? "x" : view === "side" ? "-z (front to the left)" : view === "back" || view === "bottom" ? "-x" : "x"}, up = ${view === "top" ? "-z" : view === "bottom" ? "z" : "y"} ${sl ? "slice " + sl : ""}`, 40, H - 10);
// the joints: the fitted ones (sculpted pose), or the rig's own core bones where it stands (?pose=rest)
type RB = { name: string; parent: string | null; kind: string; rest: [number, number, number] };
const restBones = rigLod && q.get("pose") === "rest" ? (j.bones as RB[]).filter((b) => ["core", "twist"].includes(b.kind)) : null;
const joints = q.get("noj") === "1" ? null : restBones ? Object.fromEntries(restBones.map((b) => [b.name, b.rest])) as Record<string, [number, number, number]>
  : await fetch("./rig/joints.json").then((x) => (x.ok ? x.json() : null)).catch(() => null) as Record<string, [number, number, number]> | null;
if (joints) {
  const P = (p: [number, number, number]): [number, number] => {
    if (view === "front") return [sx(p[0]), sy(p[1])];
    if (view === "back") return [sx(-p[0]), sy(p[1])];
    if (view === "side") return [sx(-p[2]), sy(p[1])];
    if (view === "rside") return [sx(p[2]), sy(p[1])];
    if (view === "bottom") return [sx(p[0]), sy(p[2])];
    return [sx(p[0]), sy(-p[2])];
  };
  const par = restBones ? Object.fromEntries(restBones.map((b) => [b.name, b.parent ?? ""])) as Record<string, string>
    : (await fetch("./rig/parents.json").then((x) => (x.ok ? x.json() : {})).catch(() => ({}))) as Record<string, string>;
  ctx.lineWidth = 2;
  for (const [n, p] of Object.entries(joints)) {
    const pp = par[n] && joints[par[n]];
    if (pp) { ctx.strokeStyle = "#3cf"; ctx.beginPath(); ctx.moveTo(...P(pp)); ctx.lineTo(...P(p)); ctx.stroke(); }
  }
  for (const [n, p] of Object.entries(joints)) {
    const [a, b] = P(p);
    ctx.fillStyle = "#f33"; ctx.beginPath(); ctx.arc(a, b, 3.5, 0, 7); ctx.fill();
    if (q.get("labels") !== "0") { ctx.fillStyle = "#fff"; ctx.fillText(n, a + 5, b - 4); }
  }
}
(window as unknown as { __done: boolean }).__done = true;
