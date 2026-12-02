// v11 (row 9, the owner: "fireflies"): on the Africa world's nights, fireflies over the grass round you.
//
//   where    N of them in a box (BOX m) round the camera, each over grass ground (none on sand, rock, tracks or
//            water), 0.4–1.8 m up; one that falls out of the box as you move comes back on its far side
//   how      each drifts on its own slow loops and glows in its own rhythm (a soft pulse, dark between), a
//            yellow-green light with a halo; drawn as points, additive, no depth write
//
// One draw; the CPU only moves the ones that wrap (and only when the camera has moved a metre).

import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, type Vector3 } from "three";

const BOX = 56;
const N = [0, 70, 110, 140] as const;

export class Fireflies {
  readonly points: Points;
  private readonly pos: Float32Array;
  private readonly n: number;
  private lastX = 1e9;
  private lastZ = 1e9;

  constructor(
    tier: number,
    time: { value: number },
    /** The ground's height, and whether fireflies keep to it (grass). */
    private readonly ground: (x: number, z: number) => { h: number; ok: boolean },
  ) {
    this.n = N[Math.max(0, Math.min(3, tier))];
    this.pos = new Float32Array(this.n * 3);
    const seed = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      seed[i] = Math.random();
      this.pos[i * 3 + 1] = -1000;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(this.pos, 3));
    g.setAttribute("seed", new BufferAttribute(seed, 1));
    const m = new ShaderMaterial({
      uniforms: { uTime: time },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `uniform float uTime; attribute float seed; varying float vGlow;
        void main() {
          vec3 p = position;
          float s = seed * 37.0;
          p.x += sin(uTime * (0.25 + seed * 0.2) + s) * 0.9 + sin(uTime * 0.9 + s * 2.1) * 0.2;
          p.z += cos(uTime * (0.22 + seed * 0.2) + s * 1.3) * 0.9 + cos(uTime * 1.1 + s * 1.7) * 0.2;
          p.y += sin(uTime * (0.4 + seed * 0.3) + s * 0.7) * 0.35;
          // Its own rhythm: a soft pulse every 2–4 s, dark between.
          float ph = fract(uTime / (2.0 + seed * 2.0) + seed);
          vGlow = smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.18, 0.5, ph));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          // A few pixels at most (one by your face is a speck going by, not a blob), faded right by the eye.
          gl_PointSize = min(14.0, (2.0 + 9.0 * vGlow) * 22.0 / max(1.0, -mv.z));
          vGlow *= smoothstep(0.8, 2.0, -mv.z);
        }`,
      fragmentShader: /* glsl */ `varying float vGlow;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float r = length(q) * 2.0;
          float core = smoothstep(0.35, 0.0, r);
          float halo = smoothstep(1.0, 0.0, r) * 0.35;
          vec3 col = vec3(0.78, 1.0, 0.35) * (core + halo) * (0.08 + vGlow);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.points = new Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.name = "fireflies";
  }

  /** Keep them round the camera. */
  update(cam: Vector3): void {
    if (Math.hypot(cam.x - this.lastX, cam.z - this.lastZ) < 1) return;
    const first = this.lastX > 1e8;
    this.lastX = cam.x;
    this.lastZ = cam.z;
    const P = this.pos;
    let moved = false;
    for (let i = 0; i < this.n; i++) {
      let x = P[i * 3];
      let z = P[i * 3 + 2];
      const out = first || Math.abs(x - cam.x) > BOX / 2 || Math.abs(z - cam.z) > BOX / 2;
      if (!out) continue;
      // Back in on the far side (or anywhere in the box the first time).
      if (first) {
        x = cam.x + (Math.random() - 0.5) * BOX;
        z = cam.z + (Math.random() - 0.5) * BOX;
      } else {
        x = cam.x + ((((x - cam.x + BOX / 2) % BOX) + BOX) % BOX) - BOX / 2;
        z = cam.z + ((((z - cam.z + BOX / 2) % BOX) + BOX) % BOX) - BOX / 2;
      }
      const gr = this.ground(x, z);
      P[i * 3] = x;
      P[i * 3 + 1] = gr.ok ? gr.h + 0.4 + Math.random() * 1.4 : -1000;
      P[i * 3 + 2] = z;
      moved = true;
    }
    if (moved) (this.points.geometry.attributes.position as BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    (this.points.material as ShaderMaterial).dispose();
  }
}
