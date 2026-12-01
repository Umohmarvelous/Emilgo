// ÀṢẸ's evolution in the lobby and on the MVP podium (shop/mythic.ts; the ÀṢẸ doc's "Aura" and "Crown of Spears"):
//
//   3+  embers rising round her (one Points draw, animated entirely on the GPU: each ember's life from the clock and
//       its seed) and a glyph circle burning at her feet (one disc: the Ancestral glyph's rings and chevrons, turning)
//   5   the Crown of Spears: nine blades floating in a ring over her head, turning slowly
//
// All in her core's colour, additive, no lights. Lobby only: in a match the owner wants no lights round the
// operators (her own engravings glow on her body: human/jbwPaint.ts). Up to four bodies (you, a squad mate who
// owns her, the podium); nothing allocated per frame.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";

import type { Tier } from "../graphics/tiers";
import { MYTHIC_CORES } from "../shop/mythic";
import type { Human } from "./human";

const SLOTS = 4;
const WARM = new Color(1, 0.97, 0.9);
const EMBERS = [90, 180, 320] as const; // by tier (Low, Medium, High+), at evolution 5; fewer below

const EMBER_VERT = /* glsl */ `
attribute vec3 seed;
uniform float uT; uniform float uSize; uniform float uLift;
varying float vA;
void main(){
  float life = fract(uT*(0.18 + 0.14*seed.y) + seed.x);
  float a = seed.z*6.2832 + uT*(0.4 + 0.5*seed.y)*(seed.x > 0.5 ? 1.0 : -1.0);
  float r = 0.28 + 0.32*fract(seed.y*7.31) + life*0.25;
  vec3 p = vec3(cos(a)*r, 0.05 + life*uLift, sin(a)*r);
  p.x += sin(uT*2.0 + seed.z*20.0)*0.04*life;
  vec4 mv = modelViewMatrix*vec4(p, 1.0);
  gl_Position = projectionMatrix*mv;
  vA = smoothstep(0.0, 0.12, life)*(1.0 - smoothstep(0.6, 1.0, life));
  gl_PointSize = uSize*(0.55 + 0.9*fract(seed.x*13.7))*(1.0 - life*0.5)/max(0.3, -mv.z);
}`;
const EMBER_FRAG = /* glsl */ `
uniform vec3 uC; varying float vA;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = length(d);
  float g = smoothstep(0.5, 0.0, r);
  gl_FragColor = vec4(mix(uC, vec3(1.0, 0.95, 0.85), g*g*0.6)*g*vA*1.6, 1.0);
}`;
const CIRCLE_FRAG = /* glsl */ `
uniform vec3 uC; uniform float uT; uniform float uOn;
varying vec2 vUv;
#define PI 3.14159265
void main(){
  vec2 p = (vUv - 0.5)*2.0; float r = length(p); float a = atan(p.y, p.x);
  float aw = fwidth(r)*1.5;
  float ring = smoothstep(aw, 0.0, abs(r - 0.92) - 0.012) + smoothstep(aw, 0.0, abs(r - 0.78) - 0.006);
  // chevrons and eye-diamonds between the rings, turning
  float b = a + uT*0.25;
  float seg = fract(b*18.0/PI*0.5);
  float band = step(0.8, r)*step(r, 0.9);
  float chev = smoothstep(0.08, 0.0, abs(abs(seg - 0.5)*2.0 - (r - 0.8)*10.0) - 0.08)*band;
  // spokes inward, the other way
  float c = a - uT*0.4;
  float spoke = smoothstep(0.02, 0.0, abs(fract(c*6.0/PI*0.5) - 0.5) - 0.0)*step(0.25, r)*step(r, 0.74)*0.5;
  float inner = smoothstep(aw, 0.0, abs(r - 0.3) - 0.008);
  float heart = (1.0 - smoothstep(0.0, 0.7, r))*0.18;
  float pulse = 0.75 + 0.25*sin(uT*2.2);
  float v = (ring + chev + spoke + inner)*pulse + heart;
  gl_FragColor = vec4(uC*v*uOn*1.4, 1.0);
}`;

/** Nine blades round a ring (one geometry, one draw): the Crown of Spears. */
function crownGeometry(): BufferGeometry {
  const N = 9, R = 0.2, pos: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    // a flat leaf blade standing on the ring, tipped up and out
    const pts = [[0, -0.05], [0.018, 0.02], [0, 0.13], [-0.018, 0.02]];
    const v = pts.map(([u, h]) => [c * (R + h * 0.25) - s * u, h, s * (R + h * 0.25) + c * u]);
    pos.push(...v[0], ...v[1], ...v[2], ...v[0], ...v[2], ...v[3]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  return g;
}

interface Slot {
  embers: Points;
  circle: Mesh;
  crown: Mesh;
  em: ShaderMaterial;
  cm: ShaderMaterial;
  crownMat: MeshBasicMaterial;
}

export class AsheAura {
  readonly group = new Group();
  private readonly slots: Slot[] = [];
  private t = 0;
  private readonly head = new Vector3();
  private readonly max: number;

  constructor(tier: Tier) {
    this.max = EMBERS[Math.min(2, tier)];
    const seeds = new Float32Array(this.max * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const eg = new BufferGeometry();
    eg.setAttribute("position", new BufferAttribute(new Float32Array(this.max * 3), 3));
    eg.setAttribute("seed", new BufferAttribute(seeds, 3));
    const crown = crownGeometry();
    const disc = new PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2);
    for (let i = 0; i < SLOTS; i++) {
      const em = new ShaderMaterial({
        vertexShader: EMBER_VERT,
        fragmentShader: EMBER_FRAG,
        uniforms: { uT: { value: 0 }, uSize: { value: 26 }, uLift: { value: 2.2 }, uC: { value: new Color() } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      });
      const embers = new Points(eg, em);
      embers.frustumCulled = false;
      const cm = new ShaderMaterial({
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }",
        fragmentShader: CIRCLE_FRAG,
        uniforms: { uT: { value: 0 }, uC: { value: new Color() }, uOn: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        extensions: { derivatives: true } as never,
      });
      const circle = new Mesh(disc, cm);
      circle.renderOrder = 2;
      const crownMat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
      const cr = new Mesh(crown, crownMat);
      const s: Slot = { embers, circle, crown: cr, em, cm, crownMat };
      embers.visible = circle.visible = cr.visible = false;
      this.group.add(embers, circle, cr);
      this.slots.push(s);
    }
  }

  /** Her evolution's light round each ÀṢẸ in `people` (evolution 3+), at most four. */
  update(dt: number, people: readonly (Human | null)[]): void {
    this.t += dt;
    let k = 0;
    for (const h of people) {
      if (k >= SLOTS) break;
      if (!h || !h.mesh.visible) continue;
      const evo = h.mythicStage;
      if (evo < 3) continue;
      const s = this.slots[k++];
      const core = MYTHIC_CORES[Math.max(0, Math.min(MYTHIC_CORES.length - 1, h.look.core ?? 0))].hex;
      const p = h.mesh.position;
      s.embers.visible = s.circle.visible = true;
      s.embers.position.copy(p);
      s.embers.geometry.setDrawRange(0, Math.round(this.max * (evo >= 5 ? 1 : evo >= 4 ? 0.7 : 0.45)));
      s.em.uniforms.uT.value = this.t;
      (s.em.uniforms.uC.value as Color).set(core);
      s.circle.position.set(p.x, p.y + 0.025, p.z);
      s.cm.uniforms.uT.value = this.t;
      (s.cm.uniforms.uC.value as Color).set(core);
      s.cm.uniforms.uOn.value = evo >= 4 ? 1 : 0.7;
      s.crown.visible = evo >= 5;
      if (evo >= 5) {
        h.bone("head").getWorldPosition(this.head);
        s.crown.position.set(this.head.x, this.head.y + 0.3, this.head.z);
        s.crown.rotation.y = this.t * 0.6;
        s.crownMat.color.set(core).lerp(WARM, 0.35).multiplyScalar(1.4);
      }
    }
    for (; k < SLOTS; k++) {
      const s = this.slots[k];
      s.embers.visible = s.circle.visible = s.crown.visible = false;
    }
  }

  dispose(): void {
    const done = new Set<object>();
    for (const s of this.slots) {
      for (const o of [s.embers.geometry, s.circle.geometry, s.crown.geometry, s.em, s.cm, s.crownMat]) {
        if (done.has(o)) continue;
        done.add(o);
        o.dispose();
      }
    }
  }
}
