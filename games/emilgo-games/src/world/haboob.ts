// v10 (row 7, F8 "the haboob: the upgraded Harmattan"): the Africa world's sandstorm comes as a wall.
//
// The storms themselves are the Harmattan module's (seeded: every phone knows when and from where; inside one the
// world's haze closes in, footprints go). This is what you see of one: a towering front of billowing dust, a
// curtain across the wind, that rolls in from upwind before the storm (on the horizon about 20 s ahead, reaching
// you as it starts), passes over you (the haze takes over), and rolls away downwind after it.
//
// One draw: a wide curtain (two triangles a column, 24 columns, gently bowed towards you) drawn by a shader: dark
// at the foot where the dust is thick, a churning cauliflower top lit warm, billows rising and rolling; no fog on
// it (it stands beyond the fog's reach while far off), the hills hide it. Nothing per frame but a few uniforms.

import { BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, type Vector3 } from "three";

/** How fast the front rolls (m/s); how long before the storm it shows; its height (m). */
const SPEED = 14;
const LEAD = 22;
const TALL = 170;

export class Haboob {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private t = 0;

  constructor(night: boolean) {
    const W = 24;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= W; i++) {
      const u = i / W;
      const x = (u - 0.5) * 2;
      // Bowed: the ends a little nearer you (it wraps the view as it comes).
      const z = -x * x * 0.18;
      pos.push(x, 0, z, x, 1, z);
      uv.push(u, 0, u, 1);
      if (i < W) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    this.mat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFade: { value: 0 }, uLight: { value: night ? 0.16 : 1 }, uDust: { value: new Color(0xb07a48) } },
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform float uTime; uniform float uFade; uniform float uLight; uniform vec3 uDust; varying vec2 vUv;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
        void main() {
          vec2 p = vec2(vUv.x * 26.0, vUv.y * 7.5);
          // The billows: rising and rolling forward (domain-warped noise), slower higher up.
          vec2 q = vec2(fbm(p + vec2(0.0, -uTime * 0.12)), fbm(p * 1.3 + vec2(uTime * 0.05, -uTime * 0.08) + 5.2));
          float b = fbm(p * 0.9 + q * 1.6 + vec2(uTime * 0.03, -uTime * 0.1));
          // The top: a ragged cauliflower edge, its own height along the front.
          float top = 0.62 + 0.28 * fbm(vec2(vUv.x * 9.0 + uTime * 0.02, uTime * 0.03)) + (b - 0.5) * 0.18;
          float body = smoothstep(top, top - 0.16, vUv.y);
          // Thick at the foot; the ends of the curtain fade into the haze.
          float a = body * (0.72 + 0.28 * smoothstep(0.65, 0.0, vUv.y)) * (0.75 + 0.5 * b);
          a *= smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          // Lit warm on the billows' tops, dark brown deep in and down at the foot.
          float lit = smoothstep(0.35, 0.75, b) * smoothstep(0.1, 0.8, vUv.y);
          vec3 col = mix(uDust * vec3(0.42, 0.36, 0.3), uDust * vec3(1.15, 1.08, 1.0), lit);
          col = mix(col, uDust * 0.35, smoothstep(0.3, 0.0, vUv.y) * 0.6);
          gl_FragColor = vec4(col * uLight, clamp(a, 0.0, 1.0) * uFade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.mesh.name = "haboob";
  }

  /**
   * `lead`: seconds until the next storm (−1: none coming); `since`: seconds since the last one ended (−1: none
   * yet, or long gone); (wx, wz): that storm's wind (where it blows to). `far`: the camera's far plane.
   */
  update(dt: number, cam: Vector3, far: number, lead: number, since: number, wx: number, wz: number): void {
    this.t += dt;
    let d = -1;
    let fade = 0;
    if (lead >= 0 && lead <= LEAD) {
      // Coming: upwind, nearer each second (held inside the far plane: it thickens there before it moves).
      d = -Math.min(lead * SPEED, far * 0.86);
      fade = Math.min(1, (LEAD - lead) / 4) * Math.min(1, -d / 18);
    } else if (since >= 0 && since * SPEED < far * 0.86) {
      // Gone by: downwind, further each second, thinning.
      d = since * SPEED;
      fade = Math.min(1, d / 18) * (1 - (d / (far * 0.86)) ** 2);
    }
    if (d === -1 || fade <= 0.001) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    // A curtain across the wind, d metres along it from you; as wide as the view, as tall as a storm.
    const half = far * 1.3;
    const m = this.mesh;
    m.position.set(cam.x + wx * d, Math.min(cam.y, 0) - 6, cam.z + wz * d);
    // Its x along the front (across the wind), its z towards you.
    const side = d < 0 ? 1 : -1;
    m.rotation.set(0, Math.atan2(-wx * side, -wz * side), 0);
    m.scale.set(half, TALL, half * 0.6);
    m.updateMatrix();
    this.mat.uniforms.uTime.value = this.t;
    this.mat.uniforms.uFade.value = fade;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
