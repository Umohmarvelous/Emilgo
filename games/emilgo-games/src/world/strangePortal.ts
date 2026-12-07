// v11 (the owner: "let us get more inspiration from doctor strange's portal where i think the inside of the portal
// looks kind of dark showing the place that the person is moving to and the operator walks into the portal (make it
// like a scene play) and once the portal closes it closes gradually shrinking"): the Glyph Portal as a sling-ring
// gateway.
//
//   the ring    a standing circle of sparks spinning round its rim (a dense band, and sparks thrown off it that
//               fly out along the rim and fall), an orange rim glow that flickers; it opens out from a point
//   inside      dark, showing where it goes: your own portal looks through a second camera at the far end (a small
//               picture, every other frame, only while it's open); anyone else's is a dark swirl
//   closing     it shrinks to a point, the sparks spiralling in, over CLOSE s
//
// The walk in, the step out and the camera's scene play are matchScene.ts and modes/ffa.ts.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  DoubleSide,
  type Group,
  HalfFloatType,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Points,
  RingGeometry,
  ShaderMaterial,
  type Texture,
  Vector3,
  WebGLRenderTarget,
} from "three";

import type { Tier } from "../graphics/tiers";
import { warmTarget } from "../graphics/warm";

/** The ring's radius (m): a person walks through it. */
export const PORTAL_R = 1.25;
/** Its middle's height over the ground. */
export const PORTAL_Y = 1.12;
const OPEN = 0.6;
const CLOSE = 1.1;
const SPARKS = [260, 520, 900] as const;
const VIEW_PX = [0, 192, 288] as const;

const sparkVert = /* glsl */ `
uniform float uTime; uniform float uGrow; uniform float uR; uniform float uPx;
attribute vec4 seed;
varying float vLife; varying float vFly;
void main() {
  float fly = step(0.55, seed.y);
  float life = fract(uTime * (0.55 + seed.z * 0.9) + seed.w);
  // The rim spins; closing (uGrow falling) it spirals in faster.
  float ang = seed.x + uTime * (2.3 + 2.0 * (1.0 - uGrow)) + fly * life * 0.6;
  float r = uR * uGrow * (1.0 + (seed.y - 0.5) * 0.06);
  vec3 dir = vec3(cos(ang), sin(ang), 0.0);
  vec3 tang = vec3(-sin(ang), cos(ang), 0.0);
  vec3 p = dir * r + fly * (tang * life * 0.75 + dir * life * 0.3 + vec3(0.0, -1.2, 0.0) * life * life) * uGrow;
  p.z += (seed.w - 0.5) * 0.05;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = mix(2.6, mix(3.2, 0.6, life), fly) * (0.5 + 0.5 * uGrow);
  gl_PointSize = min(18.0, sz * uPx / max(0.5, -mv.z));
  vLife = life; vFly = fly;
}`;
const sparkFrag = /* glsl */ `
uniform float uFade;
varying float vLife; varying float vFly;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  vec3 hot = mix(vec3(1.0, 0.86, 0.5), vec3(1.0, 0.42, 0.06), vFly * vLife);
  float k = mix(0.9, 1.0 - vLife, vFly) * uFade;
  gl_FragColor = vec4(hot * a * k * 1.6, 1.0);
}`;
const rimFrag = /* glsl */ `
uniform float uTime; uniform float uFade;
varying vec2 vUv; varying vec3 vP;
void main() {
  float ang = atan(vP.y, vP.x);
  float r = length(vP.xy);
  float band = 1.0 - abs(r - 1.0) / 0.09;
  float flick = 0.65 + 0.35 * sin(ang * 23.0 + uTime * 17.0) * sin(ang * 7.0 - uTime * 9.0);
  vec3 c = vec3(1.0, 0.5, 0.1) * clamp(band, 0.0, 1.0) * flick * uFade * 1.4;
  gl_FragColor = vec4(c, 1.0);
}`;
const rimVert = /* glsl */ `
varying vec2 vUv; varying vec3 vP;
void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const holeFrag = /* glsl */ `
uniform sampler2D tView; uniform float uHas; uniform float uTime; uniform float uFade;
varying vec2 vUv;
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  // A slow swirl towards the edge, the middle steady.
  float sw = smoothstep(0.5, 1.0, r) * (0.18 + 0.08 * sin(uTime * 1.3));
  float c = cos(sw), s = sin(sw);
  vec2 uv = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * 0.5 + 0.5;
  vec3 far = uHas > 0.5 && gl_FrontFacing ? texture2D(tView, uv).rgb : vec3(0.012, 0.012, 0.02);
  // Dark: the far side seen through a hole in the air, darker to the rim, a little cold.
  far *= vec3(0.4, 0.42, 0.48) * (1.0 - 0.85 * smoothstep(0.3, 1.0, r));
  far += vec3(1.0, 0.45, 0.08) * smoothstep(0.82, 1.0, r) * 0.35;
  gl_FragColor = vec4(far * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Gate {
  id: string;
  root: Object3D;
  sparks: Points;
  rim: Mesh;
  hole: Mesh;
  u: { uTime: { value: number }; uGrow: { value: number }; uFade: { value: number } };
  hu: { tView: { value: Texture | null }; uHas: { value: number }; uTime: { value: number }; uFade: { value: number } };
  grow: number;
  /** Closing since (s on this clock), or −1. */
  closing: number;
  /** Where its far end looks from (your own portal only). */
  view: { at: Vector3; look: Vector3 } | null;
}

export class StrangePortals {
  private readonly list: Gate[] = [];
  private time = 0;
  private readonly sparkGeo: BufferGeometry;
  private readonly ringGeo = new RingGeometry(0.9, 1.1, 96, 1);
  private readonly holeGeo = new CircleGeometry(1, 48);
  private rt: WebGLRenderTarget | null = null;
  private readonly cam = new PerspectiveCamera(62, 1, 0.1, 380);
  private frame = 0;

  constructor(
    private readonly tier: Tier,
    private readonly group: Group,
  ) {
    const n = SPARKS[tier];
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) seed.set([Math.random() * Math.PI * 2, Math.random(), Math.random(), Math.random()], i * 4);
    const g = new BufferGeometry();
    // (Positions come from the seeds in the shader: a dummy one so three counts the points.)
    g.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("seed", new BufferAttribute(seed, 4));
    g.boundingSphere = null;
    this.sparkGeo = g;
  }

  /** A gate opens at (x, ground y, z), its face towards `yaw` (the way you walk through it). `view`: what it shows. */
  open(id: string, x: number, y: number, z: number, yaw: number, view: { x: number; y: number; z: number } | null): void {
    this.close(id, true);
    const root = new Object3D();
    root.position.set(x, y + PORTAL_Y, z);
    // The ring's plane faces along the walk: its local +z is the walk's direction.
    root.rotation.set(0, yaw, 0);
    const u = { uTime: { value: 0 }, uGrow: { value: 0 }, uFade: { value: 1 } };
    const sparks = new Points(
      this.sparkGeo,
      new ShaderMaterial({ uniforms: { ...u, uR: { value: PORTAL_R }, uPx: { value: 260 } }, vertexShader: sparkVert, fragmentShader: sparkFrag, transparent: true, depthWrite: false, blending: AdditiveBlending }),
    );
    sparks.frustumCulled = false;
    const rim = new Mesh(this.ringGeo, new ShaderMaterial({ uniforms: u, vertexShader: rimVert, fragmentShader: rimFrag, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }));
    const hu = { tView: { value: null as Texture | null }, uHas: { value: 0 }, uTime: u.uTime, uFade: u.uFade };
    const hole = new Mesh(this.holeGeo, new ShaderMaterial({ uniforms: hu, vertexShader: rimVert, fragmentShader: holeFrag, side: DoubleSide }));
    hole.renderOrder = -1;
    // (Its picture faces the one walking in: the disc's front towards them.)
    hole.rotation.y = Math.PI;
    root.add(hole, rim, sparks);
    this.group.add(root);
    let v: Gate["view"] = null;
    if (view && VIEW_PX[this.tier] > 0) {
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      v = { at: new Vector3(view.x - fx * 1.2, view.y + 1.55, view.z - fz * 1.2), look: new Vector3(view.x + fx * 20, view.y + 1.2, view.z + fz * 20) };
    }
    this.list.push({ id, root, sparks, rim, hole, u, hu, grow: 0, closing: -1, view: v });
  }

  /** It shrinks shut (`now`: gone at once). */
  close(id: string, now = false): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i];
      if (g.id !== id) continue;
      if (now) this.drop(i);
      else if (g.closing < 0) g.closing = this.time;
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.frame++;
    let viewer: Gate | null = null;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i];
      if (g.closing >= 0) {
        const k = (this.time - g.closing) / CLOSE;
        if (k >= 1) {
          this.drop(i);
          continue;
        }
        // Eased shut: quick at first, the last of it a point of light.
        g.grow = Math.min(g.grow, 1 - k * k * (3 - 2 * k));
        g.u.uFade.value = Math.min(1, 1.6 * (1 - k));
      } else {
        g.grow = Math.min(1, g.grow + dt / OPEN);
      }
      const e = g.grow < 1 && g.closing < 0 ? 1 - (1 - g.grow) ** 3 : g.grow;
      g.u.uGrow.value = e;
      g.u.uTime.value = this.time;
      g.hole.scale.setScalar(PORTAL_R * 0.93 * Math.max(0.001, e));
      g.rim.scale.setScalar(PORTAL_R * Math.max(0.001, e));
      if (g.view && g.closing < 0) viewer = g;
    }
    if (viewer) this.look(viewer);
  }

  /** The far end's picture for your own gate (every other frame, small, without the gates in it). */
  private look(g: Gate): void {
    const w = warmTarget();
    if (!w || !g.view || this.frame % 2) return;
    const px = VIEW_PX[this.tier];
    this.rt ??= new WebGLRenderTarget(px, px, { type: HalfFloatType, depthBuffer: true });
    this.cam.position.copy(g.view.at);
    this.cam.lookAt(g.view.look);
    this.cam.updateMatrixWorld();
    const r = w.r;
    const shadows = r.shadowMap.autoUpdate;
    const was = r.getRenderTarget();
    for (const x of this.list) x.root.visible = false;
    r.shadowMap.autoUpdate = false;
    try {
      r.setRenderTarget(this.rt);
      r.clear();
      r.render(w.scene, this.cam);
    } finally {
      r.setRenderTarget(was);
      r.shadowMap.autoUpdate = shadows;
      for (const x of this.list) x.root.visible = true;
    }
    g.hu.tView.value = this.rt.texture;
    g.hu.uHas.value = 1;
  }

  private drop(i: number): void {
    const g = this.list[i];
    g.root.removeFromParent();
    (g.sparks.material as ShaderMaterial).dispose();
    (g.rim.material as ShaderMaterial).dispose();
    (g.hole.material as ShaderMaterial).dispose();
    this.list.splice(i, 1);
  }

  dispose(): void {
    for (let i = this.list.length - 1; i >= 0; i--) this.drop(i);
    this.sparkGeo.dispose();
    this.ringGeo.dispose();
    this.holeGeo.dispose();
    this.rt?.dispose();
  }
}
