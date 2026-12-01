// The mythic abilities on screen (game/modules/abilities.ts; the ÀṢẸ doc's kit), heard from the match's "abl" events:
//
//   Leopard Step       the lunge, Ancestral sparks where it starts (a tactical sprint's whoosh)
//   Ancestral Ward     the Glyph Shield's own: the block pose and the Mandala disc before the raised arm (matchScene)
//   Drums of War       the talking drum, an Ancestral glyph rippling out round them
//   Ògún's Judgement   the throw; the spear arcs to where it lands; there a bolt of lightning strikes it, a burst of
//                      sparks, an Ancestral glyph burning on the ground for the 3 s it slows (and the thunder)
//   Blood of the Leopard  a flash of gold sparks over them, the eyes' flare
//
// Two draws at most beside the glyphs' own (the spears, the bolts), both only while something flies or strikes; no
// lights; nothing allocated per frame.

import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, ShaderMaterial, Vector3 } from "three";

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

interface Bolt { mesh: Mesh; mat: ShaderMaterial; pos: Float32Array; t: number; x: number; y: number; z: number; seed: number }
interface Spear { mesh: Mesh; from: Vector3; to: Vector3; t: number; len: number }

export class AbilityFx {
  readonly group = new Group();
  private readonly bolts: Bolt[] = [];
  private readonly spears: Spear[] = [];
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
    // the spear: a leaf blade and a shaft, lit gold (it flies for 0.7 s)
    const sg = new BufferGeometry();
    const P = [
      // shaft (a thin quad pair, crossed)
      -0.015, 0, 0, 0.015, 0, 0, 0.015, 0, 1.7, -0.015, 0, 1.7,
      0, -0.015, 0, 0, 0.015, 0, 0, 0.015, 1.7, 0, -0.015, 1.7,
      // blade
      0, 0, 1.7, 0.05, 0, 1.85, 0, 0, 2.1, -0.05, 0, 1.85,
      0, 0, 1.7, 0, 0.05, 1.85, 0, 0, 2.1, 0, -0.05, 1.85,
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
  ): void {
    switch (e.ab) {
      case "step":
        if (near(e.x, e.z, 60) <= 0) return;
        act("lunge");
        this.glyphs.burst(e.x, e.h + 0.3, e.z, 3);
        if (mine) sound?.tacSprint?.();
        return;
      case "drum": {
        const n = near(e.x, e.z, 80);
        if (n > 0) {
          this.glyphs.cast(3, e.x, ground(e.x, e.z, e.h), e.z, { scale: (ABILITY.drum.range * 2) / 5.6 / 2.2, life: 1.6 });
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

  /** The spears' flight and the bolts' flicker; `cam` keeps each bolt's ribbon facing you. */
  update(dt: number, cam: Vector3): void {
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
          ox = (r - Math.floor(r) - 0.5) * 2.4 * (1 - v * 0.6);
          const r2 = Math.sin((b.seed + flick * 5.7 + k * 78.233) * 12345.678);
          oz = (r2 - Math.floor(r2) - 0.5) * 2.4 * (1 - v * 0.6);
        } else ox = oz = 0;
        const w = 0.35 + (1 - v) * 0.25;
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
    for (const b of this.bolts) {
      b.mesh.geometry.dispose();
      b.mat.dispose();
    }
    this.spears[0]?.mesh.geometry.dispose();
    (this.spears[0]?.mesh.material as MeshBasicMaterial | undefined)?.dispose();
  }
}
