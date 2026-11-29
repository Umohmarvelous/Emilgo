// v9 (row 17, the owner's pictures: "snow-capped grey peaks behind rolling green hills"): the ranges round the big
// world, past its edge. One mesh, a ring 0.9 to 3.4 km out: foothills rising off the edge into peaks of 250–600 m,
// dark green low down, grey rock above, snow on the tops (less where it's steep), the far ones paler in the haze.
// Scenery only (nobody goes there). Drawn at the far plane (its depth pinned there), so it shows on every tier
// whatever the view distance, behind everything, over the sky.

import { BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, Vector3 } from "three";

/** Gradient noise (client only: no need to agree with anyone). */
function hash(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}
function ridged(x: number, z: number, seed: number): number {
  let s = 0;
  let amp = 1;
  let f = 1;
  let norm = 0;
  // Three octaves: the finest about 120 m across, as fine as the ring's vertices can carry.
  for (let o = 0; o < 3; o++) {
    const v = 1 - Math.abs(noise(x * f, z * f, seed + o * 17));
    s += v * v * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return s / norm;
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The range's height at a point (0 inside the world). */
function heightAt(x: number, z: number, edge: number): number {
  const d = Math.max(Math.abs(x), Math.abs(z));
  const r = Math.hypot(x, z);
  const up = smooth(edge + 20, edge + 520, d);
  const far = 1 - 0.45 * smooth(2300, 3400, r);
  const peaks = Math.pow(ridged(x / 520, z / 520, 7), 1.5);
  // From about the height of the world's edge bank, up into the peaks.
  return 24 + up * far * (30 + 520 * peaks + 50 * noise(x / 260, z / 260, 9));
}

export function mountainRing(edge: number, lo: boolean): { mesh: Mesh; haze: Color; sun: Vector3 } {
  const A = lo ? 160 : 320;
  const radii: number[] = [];
  for (let r = edge * 1.06; r < 3500; r *= lo ? 1.12 : 1.07) radii.push(r);
  radii.push(3500);
  const R = radii.length;
  const pos = new Float32Array(A * R * 3);
  const col = new Float32Array(A * R * 3);
  const hs = new Float32Array(A * R);
  for (let k = 0; k < R; k++) {
    for (let a = 0; a < A; a++) {
      const th = (a / A) * Math.PI * 2;
      // The ring's inner edge hugs the square world (no gap at its corners).
      const sq = Math.max(Math.abs(Math.cos(th)), Math.abs(Math.sin(th)));
      // Out from the square's edge by the ring's step (no ring ever inside the one before).
      const r = (edge * 1.02) / sq + (radii[k] - edge * 1.02);
      const x = Math.cos(th) * r;
      const z = Math.sin(th) * r;
      const h = heightAt(x, z, edge);
      const i = k * A + a;
      pos[i * 3] = x;
      pos[i * 3 + 1] = h - 2;
      pos[i * 3 + 2] = z;
      hs[i] = h;
    }
  }
  const idx: number[] = [];
  for (let k = 0; k < R - 1; k++) {
    for (let a = 0; a < A; a++) {
      const i0 = k * A + a;
      const i1 = k * A + ((a + 1) % A);
      const j0 = i0 + A;
      const j1 = i1 + A;
      // Wound to face up (out of the ground).
      idx.push(i0, i1, j0, i1, j1, j0);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Colours by height and slope: forest, then rock, then snow (its line wandering).
  const nor = geo.attributes.normal;
  const forest = new Color(0x3d5530);
  const scrub = new Color(0x5b5a44);
  const rock = new Color(0x8a8986);
  const dark = new Color(0x4a4a50);
  const snow = new Color(0xf2f4f8);
  const c = new Color();
  for (let i = 0; i < A * R; i++) {
    const h = hs[i];
    const steep = 1 - nor.getY(i);
    const x = pos[i * 3];
    const z = pos[i * 3 + 2];
    const line = 215 + 70 * noise(x / 300, z / 300, 21) + 30 * noise(x / 70, z / 70, 23);
    c.copy(forest).lerp(scrub, smooth(60, 150, h));
    c.lerp(rock, smooth(110, 200, h + steep * 120));
    c.lerp(dark, smooth(0.35, 0.65, steep) * 0.65);
    c.lerp(snow, smooth(line, line + 40, h) * (1 - smooth(0.4, 0.62, steep)));
    // Grain: no two slopes quite the same.
    const v = 0.9 + 0.2 * hash(Math.floor(x / 23), Math.floor(z / 23), 31);
    c.multiplyScalar(v);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new BufferAttribute(col, 3));
  const haze = new Color(0xb8c4cc);
  const sun = new Vector3(0.55, 0.62, 0.35).normalize();
  const mat = new ShaderMaterial({
    uniforms: { uHaze: { value: haze }, uSun: { value: sun } },
    vertexColors: true,
    vertexShader: `
      varying vec3 vCol; varying vec3 vN; varying float vDist; varying float vH;
      void main() {
        vCol = color; vN = normal; vH = position.y;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDist = distance(wp.xz, cameraPosition.xz);
        gl_Position = projectionMatrix * viewMatrix * wp;
        // At the far plane, whatever the view distance: behind everything, never cut off.
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `
      uniform vec3 uHaze; uniform vec3 uSun;
      varying vec3 vCol; varying vec3 vN; varying float vDist; varying float vH;
      void main() {
        vec3 n = normalize(vN);
        float sunK = max(dot(n, uSun), 0.0);
        vec3 c = vCol * (0.28 + 0.82 * sunK);
        // The air between: the far ranges paler, their feet lost in the haze.
        float air = clamp(0.06 + vDist / 7000.0, 0.0, 0.55) + 0.25 * (1.0 - smoothstep(10.0, 140.0, vH));
        gl_FragColor = vec4(mix(c, uHaze, clamp(air, 0.0, 0.85)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -0.5;
  mesh.name = "mountains";
  return { mesh, haze, sun };
}
