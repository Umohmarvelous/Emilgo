// v10 (row 15, F15 "night lightning", approved): on the Africa world's night, a far-off storm on the horizon.
//
// Every 10–35 s (seeded by the clock, phone-side only: it's scenery) a strike somewhere round you, 450–900 m off:
// a jagged bolt from the cloud base to the ground (a ribbon, two forks, lit white-blue, no fog on it), flickering two
// or three times in a quarter second; the sky lights round it (nightSky's uFlash) and the land with it (the world
// adds the flash to its hemisphere light); the thunder rolls in later, by the distance (onThunder). One draw, only
// while it's lit.

import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector3 } from "three";

const SEG = 14;

export class Lightning {
  readonly mesh: Mesh;
  /** The sky's flash: strength and its direction (nightSky's uniforms). */
  readonly flash = { uFlash: { value: 0 }, uFlashDir: { value: new Vector3(1, 0.2, 0) } };
  /** Thunder: a strike `dist` metres off (the sound arrives by itself later). */
  onThunder: ((dist: number) => void) | null = null;
  private readonly pos: Float32Array;
  private readonly attr: BufferAttribute;
  private readonly mat: ShaderMaterial;
  private wait: number;
  private t = 99;
  private seed = 9001;
  private thunderIn = -1;
  private dist = 0;
  /** How lit the land is now (0…1): the world adds it to its light. */
  light = 0;

  /** `reach`: the far plane's distance (the bolt stands inside it; the thunder still comes from the real distance). */
  constructor(private readonly reach: number) {
    // Three strands (the bolt and two forks), SEG segments each, a quad a segment.
    const n = 3 * SEG * 4;
    this.pos = new Float32Array(n * 3);
    const a = new Float32Array(n);
    const idx: number[] = [];
    for (let s = 0; s < 3 * SEG; s++) {
      const o = s * 4;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      a[o] = a[o + 2] = 1;
      a[o + 1] = a[o + 3] = -1;
    }
    const g = new BufferGeometry();
    this.attr = new BufferAttribute(this.pos, 3);
    g.setAttribute("position", this.attr);
    g.setAttribute("aSide", new BufferAttribute(a, 1));
    g.setIndex(idx);
    this.mat = new ShaderMaterial({
      uniforms: { uOn: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
      vertexShader: /* glsl */ `attribute float aSide; varying float vS; void main() { vS = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform float uOn; varying float vS;
        void main() { float core = 1.0 - abs(vS); gl_FragColor = vec4(mix(vec3(0.45, 0.55, 1.0), vec3(1.0), core * core) * uOn, core * uOn); }`,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = -5;
    this.mesh.name = "lightning";
    this.wait = 6 + this.rnd() * 10;
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** A new strike round `cam`. */
  private strike(cam: Vector3): void {
    const a = this.rnd() * Math.PI * 2;
    this.dist = 450 + this.rnd() * 450;
    const d = Math.min(this.dist, this.reach * 0.88);
    const bx = cam.x + Math.cos(a) * d;
    const bz = cam.z + Math.sin(a) * d;
    const top = cam.y + d * (0.32 + this.rnd() * 0.08);
    const base = cam.y - 20;
    // Across the view: the ribbon's width runs sideways to the camera.
    const sx = -Math.sin(a);
    const sz = Math.cos(a);
    let k = 0;
    const main: [number, number, number][] = [];
    const strand = (x0: number, y0: number, z0: number, y1: number, w: number, wander: number, keep: boolean) => {
      let x = x0;
      let z = z0;
      let y = y0;
      const dy = (y1 - y0) / SEG;
      // A fork leans one way as it goes; the bolt only jitters.
      const lean = keep ? 0 : (this.rnd() < 0.5 ? -1 : 1) * wander * 0.22;
      for (let i = 0; i < SEG; i++) {
        if (keep) main.push([x, y, z]);
        const j = (this.rnd() - 0.5) * wander * 2 + lean;
        const nx = x + j * sx;
        const nz = z + j * sz;
        const ny = y + dy * (0.7 + this.rnd() * 0.6);
        const ww = w * (1 - (i / SEG) * 0.5);
        const p = this.pos;
        const o = k * 12;
        p.set([x + sx * ww, y, z + sz * ww, x - sx * ww, y, z - sz * ww, nx + sx * ww, ny, nz + sz * ww, nx - sx * ww, ny, nz - sz * ww], o);
        k++;
        x = nx;
        z = nz;
        y = ny;
      }
    };
    strand(bx, top, bz, base, 2.6, 9, true);
    // Two forks off the bolt's upper half, shorter and finer.
    for (let f = 0; f < 2; f++) {
      const [fx, fy, fz] = main[2 + Math.floor(this.rnd() * (SEG / 2))];
      strand(fx, fy, fz, fy - (top - base) * (0.2 + this.rnd() * 0.2), 1.1, 7, false);
    }
    this.attr.needsUpdate = true;
    this.flash.uFlashDir.value.set(Math.cos(a), 0.25, Math.sin(a)).normalize();
    this.t = 0;
    this.thunderIn = this.dist / 343;
  }

  update(dt: number, cam: Vector3): void {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 10 + this.rnd() * 25;
      this.strike(cam);
    }
    this.t += dt;
    // Two or three flickers in 0.3 s, then the afterglow on the clouds.
    const t = this.t;
    const on = t < 0.06 ? 1 : t < 0.1 ? 0.15 : t < 0.17 ? 0.85 : t < 0.22 ? 0.1 : t < 0.3 ? 0.6 * (1 - (t - 0.22) / 0.08) : 0;
    const glow = on > 0 ? on : Math.max(0, 0.25 - (t - 0.3) * 0.6);
    this.mesh.visible = on > 0;
    this.mat.uniforms.uOn.value = on;
    this.flash.uFlash.value = glow;
    this.light = glow * (900 / Math.max(450, this.dist)) * 0.5;
    if (this.thunderIn >= 0) {
      this.thunderIn -= dt;
      if (this.thunderIn < 0) this.onThunder?.(this.dist);
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
