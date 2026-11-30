// v10: the water of the Africa world in one draw: the sea round the coast, the lakes and the rivers cut into the
// land, all a single sheet at the sea's level wherever the ground is below it. An 8 m grid over the world (squares
// over dry land left out, so nothing is drawn under the hills) and a skirt out to the horizon. Each corner carries
// the water's depth there (turquoise over sand in the shallows, deep blue out at sea, foam at the waterline) and
// whether it's inland (rivers and lakes: greener, browner). Faked the way a game does it: no reflection pass.
// The depth that colours the water is read per pixel from the heightfield (a byte texture on its 4 m grid, filtered):
// the 8 m grid alone can't hold a river a few metres wide (it came out all foam, zig-zagged).

import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, LinearFilter, Mesh, RedFormat, ShaderMaterial, UnsignedByteType, type Vector3 } from "three";
import type { Terrain } from "../maps/open/terrain";

const STEP = 8;

export function seaMesh(T: Terrain, level: number, inland: (x: number, z: number) => number, reach: number, time: { value: number }, sky: Color, sun: Vector3, hq: boolean): Mesh {
  const H = T.half;
  const n = Math.round((H * 2) / STEP) + 1;
  const depth = new Float32Array(n * n);
  const inl = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let q = 0; q < n; q++) {
      const x = q * STEP - H;
      const z = r * STEP - H;
      depth[r * n + q] = level - T.at(x, z);
    }
  }
  const pos: number[] = [];
  const dep: number[] = [];
  const inn: number[] = [];
  const idx: number[] = [];
  const vid = new Int32Array(n * n).fill(-1);
  const vert = (q: number, r: number) => {
    const i = r * n + q;
    if (vid[i] >= 0) return vid[i];
    const x = q * STEP - H;
    const z = r * STEP - H;
    vid[i] = pos.length / 3;
    pos.push(x, level, z);
    dep.push(depth[i]);
    inn.push((inl[i] = inland(x, z)));
    return vid[i];
  };
  for (let r = 0; r < n - 1; r++) {
    for (let q = 0; q < n - 1; q++) {
      const a = r * n + q;
      // A square with no water at any corner (and none a little under the ground): left out.
      if (depth[a] < -0.6 && depth[a + 1] < -0.6 && depth[a + n] < -0.6 && depth[a + n + 1] < -0.6) continue;
      const v0 = vert(q, r);
      const v1 = vert(q + 1, r);
      const v2 = vert(q, r + 1);
      const v3 = vert(q + 1, r + 1);
      idx.push(v0, v2, v1, v1, v2, v3);
    }
  }
  // The skirt: four quads from the world's edge to the horizon (deep water).
  const F = H + reach + 400;
  for (const [x0, z0, x1, z1] of [[-F, -F, F, -H], [-F, H, F, F], [-F, -H, -H, H], [H, -H, F, H]]) {
    const b = pos.length / 3;
    pos.push(x0, level, z0, x1, level, z0, x0, level, z1, x1, level, z1);
    dep.push(12, 12, 12, 12);
    inn.push(0, 0, 0, 0);
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aD", new BufferAttribute(new Float32Array(dep), 1));
  g.setAttribute("aIn", new BufferAttribute(new Float32Array(inn), 1));
  g.setIndex(pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(idx), 1) : new BufferAttribute(new Uint16Array(idx), 1));
  g.computeBoundingSphere();
  // The depth per heightfield point: −2…+6 m in a byte.
  const tn = T.n;
  const db = new Uint8Array(tn * tn);
  for (let i = 0; i < tn * tn; i++) db[i] = Math.round(Math.max(0, Math.min(1, (level - T.h[i] + 2) / 8)) * 255);
  const dt = new DataTexture(db, tn, tn, RedFormat, UnsignedByteType);
  dt.magFilter = dt.minFilter = LinearFilter;
  dt.wrapS = dt.wrapT = ClampToEdgeWrapping;
  dt.generateMipmaps = false;
  dt.needsUpdate = true;
  const m = new Mesh(g, seaMaterial(time, sky, sun, hq, dt, H, T.step * (tn - 1) + T.step));
  m.renderOrder = 2;
  m.frustumCulled = false;
  m.name = "sea";
  return m;
}

function seaMaterial(time: { value: number }, sky: Color, sun: Vector3, hq: boolean, depth: DataTexture, half: number, span: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: time, uSky: { value: sky.clone() }, uSun: { value: sun.clone().normalize() }, uDep: { value: depth }, uHalf: { value: half }, uSpan: { value: span }, uTexel: { value: 0.5 / depth.image.width }, fogColor: { value: new Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } },
    defines: { HQ: hq ? 1 : 0 },
    vertexShader: /* glsl */ `attribute float aD; attribute float aIn; varying float vD; varying float vIn; varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vD = aD; vIn = aIn; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform vec3 uSky; uniform vec3 uSun; uniform sampler2D uDep; uniform float uHalf; uniform float uSpan; uniform float uTexel; varying float vD; varying float vIn; varying vec3 vW;
      #include <fog_pars_fragment>
      float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hsh(i), hsh(i + vec2(1, 0)), f.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), f.x), f.y); }
      float wav(vec2 p) {
        float h = vn(p * 0.35 + vec2(uTime * 0.21, uTime * 0.13)) * 0.6;
        #if HQ
        h += vn(p * 1.3 + vec2(-uTime * 0.4, uTime * 0.3)) * 0.28 + vn(p * 3.7 + vec2(uTime * 0.7, -uTime * 0.5)) * 0.12;
        #endif
        return h;
      }
      void main() {
        // Inside the world the heightfield's depth (texel centres on its grid points); the skirt keeps its own.
        float inW = step(abs(vW.x), uHalf) * step(abs(vW.z), uHalf);
        float dt = texture2D(uDep, (vW.xz + uHalf) / uSpan + uTexel).r * 8.0 - 2.0;
        float d = max(mix(vD, dt, inW), 0.0);
        vec2 p = vW.xz;
        float e = 0.1;
        float h0 = wav(p);
        float k = mix(0.5, 0.2, vIn);
        vec3 n = normalize(vec3((wav(p + vec2(e, 0.0)) - h0) / e * k, 1.0, (wav(p + vec2(0.0, e)) - h0) / e * k));
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        // The sea: turquoise over the sand, deep blue further out. Inland: river green-brown.
        // (v10: the shallows less pool-like: a sea-green over sand; rivers a silty brown-green.)
        vec3 shallow = mix(vec3(0.12, 0.36, 0.36), vec3(0.26, 0.25, 0.14), vIn);
        vec3 deep = mix(vec3(0.015, 0.08, 0.16), vec3(0.07, 0.09, 0.05), vIn);
        vec3 body = mix(shallow, deep, smoothstep(0.2, mix(5.0, 1.6, vIn), d));
        vec3 col = mix(body, uSky * 0.9, clamp(fres, 0.0, mix(0.55, 0.32, vIn)));
        #if HQ
        vec3 r = reflect(-v, n);
        col += vec3(1.0, 0.96, 0.86) * (pow(max(dot(r, uSun), 0.0), 260.0) * 5.0 + pow(max(dot(r, uSun), 0.0), 30.0) * 0.15);
        #endif
        // Foam where the water meets the land, breaking and drawing back.
        float surf = 0.5 + 0.5 * sin(uTime * 1.3 + (vW.x + vW.z) * 0.15);
        float foam = (1.0 - smoothstep(0.0, 0.22 + 0.18 * surf, d)) * (0.55 + 0.45 * vn(p * 1.8 + uTime * 0.5));
        col = mix(col, vec3(0.9, 0.93, 0.92), foam * mix(0.8, 0.35, vIn));
        float a = mix(0.72, 0.97, smoothstep(0.0, 1.5, d));
        gl_FragColor = vec4(col, max(a, foam * 0.85));
        #include <fog_fragment>
      }`,
    transparent: true,
    fog: true,
    depthWrite: false,
  });
}
