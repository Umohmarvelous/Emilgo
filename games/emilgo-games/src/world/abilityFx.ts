// The mythic abilities on screen (game/modules/abilities.ts; the ÀṢẸ doc's kit), heard from the match's "abl" events:
//
//   Leopard Step       the lunge, Ancestral sparks where it starts (a tactical sprint's whoosh); from her level 4,
//                      three gold afterimages of her left along the dash, fading (2 Dec 2026)
//   (level 4)          her glyph footprints: a small Ancestral glyph flashing where each foot lands, on your own
//                      operator only (the owner's v5 rule: no footprints that trace a player for anyone else)
//   Ancestral Ward     the dome (2 Dec 2026): a gold glyph dome round her, 2.4 m, for 4 s: it burns in from the
//                      crown down, its Mandala linework turning and electricity crawling it; it fades out the last
//                      half second; rounds breaking on it spark where they hit (matchScene "warded")
//   Drums of War       the talking drum, an Ancestral glyph rippling out round them
//   Ògún's Judgement   the throw; the spear arcs to where it lands; there a bolt of lightning strikes it, a burst of
//                      sparks, an Ancestral glyph burning on the ground for the 3 s it slows (and the thunder)
//   Blood of the Leopard  a flash of gold sparks over them, the eyes' flare
//
// Two draws at most beside the glyphs' own (the spears, the bolts), both only while something flies or strikes; no
// lights; nothing allocated per frame.

import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, type SkinnedMesh, SphereGeometry, Vector3 } from "three";

import { DOME } from "../content/items";

import type { MatchEvent } from "../game/core/module";
import { ABILITY } from "../game/modules/abilities";
import type { Glyphs } from "./glyphs";

const BOLTS = 3;
const SPEARS = 4;
const SEG = 16;

const BOLT_FRAG = /* glsl */ `
uniform float uA; varying float vU; varying float vSide;
void main(){
  float core = 1.0 - smoothstep(0.0, 1.0, abs(vSide));
  vec3 c = mix(vec3(1.0, 0.78, 0.35), vec3(1.0, 0.98, 0.92), core*core);
  gl_FragColor = vec4(c*(0.35 + core*1.6)*uA, 1.0);
}`;
const BOLT_VERT = /* glsl */ `
attribute float side; varying float vU; varying float vSide;
void main(){ vSide = side; vU = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }`;

const DOMES = 4;
const DOME_VERT = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vIn;
uniform float uR;
void main(){
  vP = position;
  // the camera inside the dome (it follows its own operator close): seen from inside, it keeps out of the way
  vIn = step(length(cameraPosition - (modelMatrix*vec4(0.0, 0.0, 0.0, 1.0)).xyz), uR*1.05);
  vec4 w = modelMatrix*vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix)*normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix*viewMatrix*w;
}`;
// The Mandala's linework on a dome: rings of latitude, meridians that turn, a crawl of electricity; the rim bright
// where you see it edge-on; burnt in from the crown down (uIn), faded out (uA).
const DOME_FRAG = /* glsl */ `
uniform float uT; uniform float uIn; uniform float uA; uniform float uR; uniform vec3 uC;
varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vIn;
float line(float x, float w){ float d = abs(fract(x) - 0.5); return smoothstep(w, 0.0, 0.5 - d); }
void main(){
  float lat = asin(clamp(vP.y/uR, 0.0, 1.0));          // 0 at the foot, π/2 at the crown
  float lon = atan(vP.z, vP.x);
  float u = lat/1.5708;
  // burnt in from the crown down: a white-hot front
  float front = 1.0 - uIn;
  if (u < front - 0.02) discard;
  float edge = smoothstep(0.08, 0.0, abs(u - front))*step(0.001, uIn)*(1.0 - step(0.999, uIn));
  float rings = line(u*6.0, 0.025) + line(u*18.0 + 0.5, 0.012)*0.4;
  float mer = line(lon*12.0/6.2832 + uT*0.25, 0.018) + line(lon*24.0/6.2832 - uT*0.4, 0.01)*0.5;
  // the crawl: a thin broken thread wandering the dome
  float cr = sin(lon*7.0 + uT*9.0 + sin(u*20.0 - uT*6.0)*2.0);
  float crawl = smoothstep(0.992, 1.0, cr)*step(0.5, fract(sin(floor(uT*14.0) + lon)*43.1));
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
  float foot = smoothstep(0.06, 0.0, u);
  // 7 Dec 2026 (the owner: "more lighting effects"): a band of light climbing the dome, a hotter rim and foot.
  float band = smoothstep(0.1, 0.0, abs(u - fract(uT*0.35)))*0.5;
  float g = 0.02 + rings*0.36 + mer*0.26 + crawl*0.9 + rim*0.55 + foot*0.9 + band;
  vec3 c = mix(uC, vec3(1.0, 0.97, 0.88), clamp(crawl + edge, 0.0, 1.0));
  gl_FragColor = vec4(c*(g + edge*1.5)*uA*mix(1.0, 0.35, vIn), 1.0);
}`;

// Her glyph footprints: a small Ancestral glyph (a ring, a cross, four dots) burning out on the ground.
const PRINTS = 10;
const PRINT_LIFE = 0.9;
const PRINT_VERT = /* glsl */ `
attribute float aAge; varying vec2 vU; varying float vAge;
void main(){ vU = uv*2.0 - 1.0; vAge = aAge; gl_Position = projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position, 1.0); }`;
const PRINT_FRAG = /* glsl */ `
uniform vec3 uC; varying vec2 vU; varying float vAge;
void main(){
  if (vAge >= 1.0) discard;
  float r = length(vU);
  float ring = smoothstep(0.08, 0.0, abs(r - 0.78)) + smoothstep(0.05, 0.0, abs(r - 0.5))*0.7;
  float cross = smoothstep(0.06, 0.0, min(abs(vU.x), abs(vU.y)))*step(r, 0.5);
  vec2 d = abs(vU) - vec2(0.55);
  float dots = smoothstep(0.12, 0.05, length(d));
  float g = (ring + cross + dots)*step(r, 0.95);
  float hot = 1.0 - smoothstep(0.0, 0.25, vAge);
  vec3 c = mix(uC, vec3(1.0, 0.95, 0.85), hot);
  gl_FragColor = vec4(c*g*(1.0 - vAge)*1.4, 1.0);
}`;
const GHOSTS = 6;
const GHOST_LIFE = 0.45;

interface Ghost { mesh: SkinnedMesh | null; mat: MeshBasicMaterial; t: number }

interface Dome { mesh: Mesh; mat: ShaderMaterial; t: number; follow: ((out: Vector3) => boolean) | null }

interface Bolt { mesh: Mesh; mat: ShaderMaterial; pos: Float32Array; t: number; x: number; y: number; z: number; seed: number }
interface Spear { mesh: Mesh; from: Vector3; to: Vector3; t: number; len: number }

export class AbilityFx {
  readonly group = new Group();
  private readonly bolts: Bolt[] = [];
  private readonly spears: Spear[] = [];
  private readonly domes: Dome[] = [];
  private readonly ghosts: Ghost[] = [];
  /** Afterimages still to take: when, and from whom. */
  private readonly toTake: { at: number; take: (mat: MeshBasicMaterial) => SkinnedMesh | null }[] = [];
  private readonly prints: InstancedMesh;
  private readonly printAge: InstancedBufferAttribute;
  private printNext = 0;
  private readonly _m = new Matrix4();
  private readonly _v = new Vector3();
  private readonly _w = new Vector3();

  constructor(private readonly glyphs: Glyphs) {
    for (let i = 0; i < BOLTS; i++) {
      const pos = new Float32Array((SEG + 1) * 2 * 3);
      const side = new Float32Array((SEG + 1) * 2);
      const idx: number[] = [];
      for (let k = 0; k <= SEG; k++) {
        side[k * 2] = -1;
        side[k * 2 + 1] = 1;
        if (k < SEG) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(pos, 3));
      g.setAttribute("side", new BufferAttribute(side, 1));
      g.setIndex(idx);
      const mat = new ShaderMaterial({ vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, uniforms: { uA: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
      const mesh = new Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.bolts.push({ mesh, mat, pos, t: 9, x: 0, y: 0, z: 0, seed: i * 17 + 3 });
    }
    // the Ward's domes (one geometry, a material each: their own clocks)
    const dg = new SphereGeometry(DOME.r, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    for (let i = 0; i < DOMES; i++) {
      const mat = new ShaderMaterial({
        vertexShader: DOME_VERT,
        fragmentShader: DOME_FRAG,
        uniforms: { uT: { value: 0 }, uIn: { value: 0 }, uA: { value: 0 }, uR: { value: DOME.r }, uC: { value: new Color(1.0, 0.62, 0.16) } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
      });
      const mesh = new Mesh(dg, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.domes.push({ mesh, mat, t: 9, follow: null });
    }
    // the afterimages' materials (a pool: each ghost fades on its own)
    for (let i = 0; i < GHOSTS; i++) {
      this.ghosts.push({ mesh: null, mat: new MeshBasicMaterial({ color: new Color(1.0, 0.6, 0.15), transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }), t: 9 });
    }
    // the footprints: one instanced draw
    const pg = new PlaneGeometry(0.34, 0.34).rotateX(-Math.PI / 2);
    this.printAge = new InstancedBufferAttribute(new Float32Array(PRINTS).fill(1), 1);
    this.printAge.setUsage(DynamicDrawUsage);
    pg.setAttribute("aAge", this.printAge);
    this.prints = new InstancedMesh(pg, new ShaderMaterial({ vertexShader: PRINT_VERT, fragmentShader: PRINT_FRAG, uniforms: { uC: { value: new Color(1.0, 0.62, 0.16) } }, transparent: true, depthWrite: false, blending: AdditiveBlending }), PRINTS);
    this.prints.frustumCulled = false;
    this.prints.visible = false;
    this.group.add(this.prints);
    // the spear: a leaf blade and a shaft, lit gold (it flies for 0.7 s)
    const sg = new BufferGeometry();
    const P = [
      // shaft (a thin quad pair, crossed)
      -0.04, 0, 0, 0.04, 0, 0, 0.04, 0, 1.7, -0.04, 0, 1.7,
      0, -0.04, 0, 0, 0.04, 0, 0, 0.04, 1.7, 0, -0.04, 1.7,
      // blade
      0, 0, 1.7, 0.1, 0, 1.88, 0, 0, 2.2, -0.1, 0, 1.88,
      0, 0, 1.7, 0, 0.1, 1.88, 0, 0, 2.2, 0, -0.1, 1.88,
    ];
    sg.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
    sg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15]);
    const sm = new MeshBasicMaterial({ color: new Color(1.0, 0.72, 0.25).multiplyScalar(1.6), transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
    for (let i = 0; i < SPEARS; i++) {
      const mesh = new Mesh(sg, sm);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.spears.push({ mesh, from: new Vector3(), to: new Vector3(), t: 9, len: 0.7 });
    }
  }

  /**
   * An event from the match. `near(x, z)`: 0 too far to draw, else how near (1 at you); `ground(x, z, h)`: the
   * ground's height there; `act`: play an action on body `id`; `sound`: what to play.
   */
  onEvent(
    e: Extract<MatchEvent, { type: "abl" }>,
    from: { x: number; z: number; h: number } | null,
    near: (x: number, z: number, r: number) => number,
    ground: (x: number, z: number, h: number) => number,
    act: (kind: "lunge" | "push") => void,
    sound: { drum?(near: boolean): void; thunder?(dist: number): void; tacSprint?(): void; eyeFlash?(near: boolean): void; explosion?(near: number): void } | null,
    mine: boolean,
    ghost: ((mat: MeshBasicMaterial) => SkinnedMesh | null) | null = null,
  ): void {
    switch (e.ab) {
      case "step":
        if (near(e.x, e.z, 60) <= 0) return;
        act("lunge");
        // (level 4: three afterimages left along the dash)
        if (ghost) for (const at of [0.05, 0.13, 0.21]) this.toTake.push({ at, take: ghost });
        this.glyphs.burst(e.x, e.h + 0.3, e.z, 3);
        if (mine) sound?.tacSprint?.();
        return;
      case "drum": {
        const n = near(e.x, e.z, 80);
        if (n > 0) {
          this.glyphs.cast(3, e.x, ground(e.x, e.z, e.h), e.z, { scale: (ABILITY.drum.range * 2) / 5.6 / 2.2, life: 3.2 });
          sound?.drum?.(mine || n > 0.6);
        }
        return;
      }
      case "ult": {
        act("push");
        if (!from || near(e.x, e.z, 120) <= 0) return;
        const s = this.spears.find((q) => q.t >= q.len) ?? this.spears[0];
        s.from.set(from.x, from.h + 1.6, from.z);
        s.to.set(e.x, ground(e.x, e.z, e.h) + 0.6, e.z);
        s.t = 0;
        s.len = ABILITY.ult.delay;
        s.mesh.visible = true;
        return;
      }
      case "strike": {
        const n = near(e.x, e.z, 160);
        if (n <= 0) return;
        const y = ground(e.x, e.z, e.h);
        const b = this.bolts.find((q) => q.t >= 0.5) ?? this.bolts[0];
        b.t = 0;
        b.x = e.x;
        b.y = y;
        b.z = e.z;
        b.seed += 7;
        b.mesh.visible = true;
        this.glyphs.burst(e.x, y + 0.5, e.z, 3);
        this.glyphs.cast(3, e.x, y, e.z, { scale: (ABILITY.ult.r * 2) / 5.6, life: ABILITY.ult.slowS });
        sound?.explosion?.(n);
        sound?.thunder?.(Math.max(0, (1 - n) * 120));
        return;
      }
      case "shell":
        if (near(e.x, e.z, 50) <= 0) return;
        this.glyphs.burst(e.x, e.h + 1.2, e.z, 1);
        sound?.eyeFlash?.(mine);
        return;
      default:
        return;
    }
  }

  /**
   * The Ancestral Ward's dome round a body: `follow` puts its foot where the body stands (false: the ward is over,
   * or the body gone: it fades out at once).
   */
  dome(follow: (out: Vector3) => boolean): void {
    const d = this.domes.find((q) => !q.follow) ?? this.domes.reduce((a, b) => (a.t > b.t ? a : b));
    d.t = 0;
    d.follow = follow;
    d.mesh.visible = true;
  }

  /** A glyph footprint where a foot came down (x, ground y, z; the way the body faces). */
  print(x: number, y: number, z: number, yaw: number): void {
    const k = this.printNext;
    this.printNext = (k + 1) % PRINTS;
    this._m.makeRotationY(yaw).setPosition(x, y + 0.03, z);
    this.prints.setMatrixAt(k, this._m);
    this.prints.instanceMatrix.needsUpdate = true;
    (this.printAge.array as Float32Array)[k] = 0;
    this.prints.visible = true;
  }

  /** The spears' flight and the bolts' flicker; `cam` keeps each bolt's ribbon facing you. */
  update(dt: number, cam: Vector3): void {
    // the afterimages: taken on time, fading
    for (let k = this.toTake.length - 1; k >= 0; k--) {
      const q = this.toTake[k];
      q.at -= dt;
      if (q.at > 0) continue;
      this.toTake.splice(k, 1);
      const g = this.ghosts.find((x) => !x.mesh) ?? this.ghosts.reduce((a, b) => (a.t > b.t ? a : b));
      if (g.mesh) {
        g.mesh.removeFromParent();
        g.mesh.skeleton.dispose();
      }
      const mesh = q.take(g.mat);
      if (mesh) {
        g.mesh = mesh;
        g.t = 0;
        this.group.add(mesh);
      } else g.mesh = null;
    }
    for (const g of this.ghosts) {
      if (!g.mesh) continue;
      g.t += dt;
      if (g.t >= GHOST_LIFE) {
        g.mesh.removeFromParent();
        g.mesh.skeleton.dispose();
        g.mesh = null;
        continue;
      }
      g.mat.opacity = 0.55 * (1 - g.t / GHOST_LIFE);
    }
    // the footprints burning out
    if (this.prints.visible) {
      const a = this.printAge.array as Float32Array;
      let any = false;
      for (let k = 0; k < PRINTS; k++) {
        if (a[k] >= 1) continue;
        a[k] = Math.min(1, a[k] + dt / PRINT_LIFE);
        any = true;
      }
      this.printAge.needsUpdate = true;
      this.prints.visible = any;
    }
    for (const d of this.domes) {
      if (!d.follow) continue;
      d.t += dt;
      const on = d.t < DOME.s && d.follow(this._v);
      if (!on) {
        d.follow = null;
        d.mesh.visible = false;
        continue;
      }
      d.mesh.position.copy(this._v);
      const u = d.mat.uniforms;
      u.uT.value = d.t;
      // 7 Dec 2026: burnt in slowly (1.1 s, eased) and closed slowly (1.4 s), brighter, a slow breath through it.
      const k = Math.min(1, d.t / 1.1);
      u.uIn.value = k * k * (3 - 2 * k);
      const out = Math.min(1, (DOME.s - d.t) / 1.4);
      u.uA.value = out * out * (3 - 2 * out) * (1.25 + 0.2 * Math.sin(d.t * 3.1) + 0.1 * Math.sin(d.t * 23));
    }
    for (const s of this.spears) {
      if (s.t >= s.len) continue;
      s.t += dt;
      if (s.t >= s.len) {
        s.mesh.visible = false;
        continue;
      }
      const u = s.t / s.len;
      const p = this._v.lerpVectors(s.from, s.to, u);
      p.y += Math.sin(u * Math.PI) * Math.max(1.5, s.from.distanceTo(s.to) * 0.18);
      // pointing along the arc's tangent
      const q = this._w.subVectors(s.to, s.from);
      q.y += Math.cos(u * Math.PI) * Math.PI * Math.max(1.5, s.from.distanceTo(s.to) * 0.18);
      s.mesh.position.copy(p);
      s.mesh.lookAt(p.x + q.x, p.y + q.y, p.z + q.z);
    }
    for (const b of this.bolts) {
      if (b.t >= 0.5) continue;
      b.t += dt;
      if (b.t >= 0.5) {
        b.mesh.visible = false;
        continue;
      }
      // a jagged bolt from 40 m up to the ground, re-drawn on each flicker, its ribbon turned to the camera
      const flick = Math.floor(b.t * 18);
      const dx = cam.x - b.x, dz = cam.z - b.z, dl = Math.hypot(dx, dz) || 1;
      const sx = -dz / dl, sz = dx / dl;
      let ox = 0, oz = 0;
      for (let k = 0; k <= SEG; k++) {
        const v = k / SEG;
        const y = b.y + (1 - v) * 40;
        if (k > 0 && k < SEG) {
          const r = Math.sin((b.seed + flick * 3.1 + k * 12.9898) * 43758.5453);
          ox = (r - Math.floor(r) - 0.5) * 4.2 * (1 - v * 0.6);
          const r2 = Math.sin((b.seed + flick * 5.7 + k * 78.233) * 12345.678);
          oz = (r2 - Math.floor(r2) - 0.5) * 4.2 * (1 - v * 0.6);
        } else ox = oz = 0;
        const w = 0.6 + (1 - v) * 0.5;
        const o = k * 6, P = b.pos;
        P[o] = b.x + ox - sx * w;
        P[o + 1] = y;
        P[o + 2] = b.z + oz - sz * w;
        P[o + 3] = b.x + ox + sx * w;
        P[o + 4] = y;
        P[o + 5] = b.z + oz + sz * w;
      }
      (b.mesh.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
      b.mat.uniforms.uA.value = (flick % 3 === 1 ? 0.35 : 1) * (1 - b.t / 0.5);
    }
  }

  dispose(): void {
    for (const g of this.ghosts) {
      if (g.mesh) {
        g.mesh.removeFromParent();
        g.mesh.skeleton.dispose();
      }
      g.mat.dispose();
    }
    this.prints.geometry.dispose();
    (this.prints.material as ShaderMaterial).dispose();
    this.domes[0]?.mesh.geometry.dispose();
    for (const d of this.domes) d.mat.dispose();
    for (const b of this.bolts) {
      b.mesh.geometry.dispose();
      b.mat.dispose();
    }
    this.spears[0]?.mesh.geometry.dispose();
    (this.spears[0]?.mesh.material as MeshBasicMaterial | undefined)?.dispose();
  }
}
