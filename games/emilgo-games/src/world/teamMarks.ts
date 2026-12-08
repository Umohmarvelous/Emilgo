// 7 Dec 2026 (the owner: "give all separate teammates separate colors ... just like CODM that there's the red team
// that has a red badge on their clothes ... add more striking identification that can be easily identified from a
// far distance"): in a match with squads, every body wears its squad's colour three ways:
//
//   over the head  a chevron in the colour, the same size on screen near or far (your squadmates' through walls;
//                  a rival's only in plain view, within RIVAL_RANGE)
//   at the feet    a ring of the colour on the ground round them, glowing
//   on the body    a band on each arm (Human.setTeam, when the body has it)
//
// Your own squad is always blue, the others red, then the rest of PALETTE. Two draws for every body together
// (instanced), no lights, nothing allocated per frame.

import {
  AdditiveBlending,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type Camera,
  type Group,
} from "three";

/** Your squad, then the rivals' squads in turn. */
export const PALETTE = [0x2f8cff, 0xff3b30, 0xffa21a, 0x34d058, 0xb05cff, 0xffe14a, 0x1ad1d1, 0xff5fa8] as const;
const RIVAL_RANGE = 70;
const MAX = 64;

const CHEV_VERT = /* glsl */ `
attribute vec3 aCol; attribute float aOn; varying vec2 vUv; varying vec3 vCol; varying float vOn;
uniform float uPx;
void main(){
  vUv = uv; vCol = aCol; vOn = aOn;
  vec4 c = viewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // the same size on screen at any distance: uPx world units per pixel at 1 m, times the distance
  float s = uPx * -c.z * 26.0;
  c.xy += position.xy * s;
  gl_Position = projectionMatrix * c;
}`;
const CHEV_FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vCol; varying float vOn;
void main(){
  if (vOn < 0.5) discard;
  vec2 p = vUv * 2.0 - 1.0;
  // a downward chevron (a V): two bars meeting at the bottom, with a dark rim
  float v = p.y - (abs(p.x) * 1.05 - 0.45);
  float band = smoothstep(0.3, 0.22, abs(v)) * step(abs(p.x), 0.9);
  float rim = smoothstep(0.44, 0.34, abs(v)) * step(abs(p.x), 0.97) - band;
  vec3 c = vCol * band + vec3(0.02) * rim;
  float al = max(band, rim * 0.8);
  if (al < 0.02) discard;
  gl_FragColor = vec4(c + vCol * band * 0.35, al);
}`;
const RING_VERT = /* glsl */ `
attribute vec3 aCol; attribute float aOn; varying vec2 vUv; varying vec3 vCol; varying float vOn;
void main(){ vUv = uv; vCol = aCol; vOn = aOn; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`;
const RING_FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vCol; varying float vOn; uniform float uT;
void main(){
  if (vOn < 0.5) discard;
  float r = length(vUv * 2.0 - 1.0);
  float ring = smoothstep(0.1, 0.0, abs(r - 0.82)) + smoothstep(0.35, 0.0, abs(r - 0.82)) * 0.35;
  float pulse = 0.8 + 0.2 * sin(uT * 3.0);
  gl_FragColor = vec4(vCol * ring * pulse * 1.3, 1.0);
}`;

export interface TeamBody {
  x: number;
  y: number;
  z: number;
  /** Their squad's colour slot (0 yours … PALETTE). */
  slot: number;
  mine: boolean;
  alive: boolean;
  me: boolean;
}

export class TeamMarks {
  private readonly chev: InstancedMesh;
  private readonly ring: InstancedMesh;
  private readonly cols: InstancedBufferAttribute;
  private readonly ons: InstancedBufferAttribute;
  private readonly ringCols: InstancedBufferAttribute;
  private readonly ringOns: InstancedBufferAttribute;
  private readonly uPx = { value: 0.002 };
  private readonly uT = { value: 0 };
  private readonly m = new Matrix4();
  private readonly c = new Color();

  constructor(parent: Group) {
    const cg = new PlaneGeometry(1, 1);
    this.cols = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage);
    this.ons = new InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(DynamicDrawUsage);
    cg.setAttribute("aCol", this.cols);
    cg.setAttribute("aOn", this.ons);
    this.chev = new InstancedMesh(cg, new ShaderMaterial({ vertexShader: CHEV_VERT, fragmentShader: CHEV_FRAG, uniforms: { uPx: this.uPx }, transparent: true, depthWrite: false }), MAX);
    this.chev.frustumCulled = false;
    this.chev.renderOrder = 6;
    const rg = new PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
    this.ringCols = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage);
    this.ringOns = new InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(DynamicDrawUsage);
    rg.setAttribute("aCol", this.ringCols);
    rg.setAttribute("aOn", this.ringOns);
    this.ring = new InstancedMesh(rg, new ShaderMaterial({ vertexShader: RING_VERT, fragmentShader: RING_FRAG, uniforms: { uT: this.uT }, transparent: true, blending: AdditiveBlending, depthWrite: false }), MAX);
    this.ring.frustumCulled = false;
    this.ring.renderOrder = 3;
    this.chev.count = this.ring.count = 0;
    parent.add(this.ring, this.chev);
  }

  /** Each frame: where every body is (its index's slot), seen from `cam`; `see(x, y, z)`: in plain view of it. */
  update(dt: number, bodies: readonly TeamBody[], cam: Camera & { fov?: number }, viewH: number, see: (b: TeamBody) => boolean): void {
    this.uT.value += dt;
    // world units per pixel at 1 m from the lens
    this.uPx.value = (2 * Math.tan(((cam.fov ?? 60) * Math.PI) / 360)) / Math.max(1, viewH);
    const n = Math.min(MAX, bodies.length);
    const cp = cam.position;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      this.c.setHex(PALETTE[b.slot % PALETTE.length]);
      const d = Math.hypot(b.x - cp.x, b.z - cp.z);
      // the chevron: never over yourself; squadmates always (through walls: drawn over all); rivals in plain view
      const chevOn = b.alive && !b.me && (b.mine || (d < RIVAL_RANGE && see(b)));
      this.m.makeTranslation(b.x, b.y + 2.45, b.z);
      this.chev.setMatrixAt(i, this.m);
      this.cols.setXYZ(i, this.c.r, this.c.g, this.c.b);
      this.ons.setX(i, chevOn ? 1 : 0);
      this.m.makeTranslation(b.x, b.y + 0.06, b.z);
      this.ring.setMatrixAt(i, this.m);
      this.ringCols.setXYZ(i, this.c.r, this.c.g, this.c.b);
      this.ringOns.setX(i, b.alive && d < 90 ? 1 : 0);
    }
    (this.chev.material as ShaderMaterial).depthTest = false;
    this.chev.count = this.ring.count = n;
    for (const a of [this.cols, this.ons, this.ringCols, this.ringOns]) a.needsUpdate = true;
    this.chev.instanceMatrix.needsUpdate = true;
    this.ring.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.chev.removeFromParent();
    this.ring.removeFromParent();
    this.chev.geometry.dispose();
    this.ring.geometry.dispose();
    (this.chev.material as ShaderMaterial).dispose();
    (this.ring.material as ShaderMaterial).dispose();
  }
}
