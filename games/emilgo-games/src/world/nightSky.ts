// v10 (row 7): the Sahara night sky (the owner: "dark mode change the sky to realistic night sky with less light").
// One sphere round the camera, drawn by a shader (the sky is always code): a deep blue-black dome going to a faint
// warm glow at the horizon; stars of every brightness, a few coloured, twinkling; the Milky Way as a dusty band
// with dark lanes across a great circle; a low full moon with a halo. No texture. One draw.
// v11 (row 9, the owner: "shooting stars"): now and then (one every 7 s at most, most periods) a meteor streaks
// along a short arc of a great circle, a bright head and a fading tail, gone in under a second.

import { BackSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";

/** Where the moon hangs (and the moonlight comes from): low in the south-west. */
export function moonDir(out: Vector3): Vector3 {
  return out.set(-0.55, 0.42, 0.72).normalize();
}

/** v10 (row 15): `flash`: a lightning strike's light on the clouds (world/lightning.ts), strength and direction. */
export function nightSky(radius: number, time: { value: number }, hq: boolean, flash?: { uFlash: { value: number }; uFlashDir: { value: Vector3 } }): Mesh {
  const g = new SphereGeometry(radius, 48, 24);
  const m = new ShaderMaterial({
    uniforms: { uTime: time, uFlash: flash?.uFlash ?? { value: 0 }, uFlashDir: flash?.uFlashDir ?? { value: new Vector3(1, 0, 0) } },
    defines: { HQ: hq ? 1 : 0 },
    side: BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `varying vec3 vD;
      void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform float uFlash; uniform vec3 uFlashDir; varying vec3 vD;
      float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n3(p); p *= 2.07; a *= 0.5; } return s; }
      // Stars on a cube-ish cell grid of the direction: one star a cell at most, its own brightness and colour.
      vec3 stars(vec3 d, float scale, float keep) {
        vec3 p = d * scale; vec3 c = floor(p); vec3 f = fract(p) - 0.5;
        float r = h31(c);
        if (r > keep) return vec3(0.0);
        vec3 o = vec3(h31(c + 7.1), h31(c + 13.7), h31(c + 21.3)) - 0.5;
        float dd = length(f - o * 0.7);
        float b = pow(h31(c + 3.3), 6.0) * 2.4 + 0.15;
        float tw = 0.75 + 0.25 * sin(uTime * (2.0 + r * 9.0) + r * 60.0);
        vec3 col = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.65), step(0.7, h31(c + 5.5)));
        return col * b * tw * smoothstep(0.09, 0.0, dd);
      }
      // A shooting star: period k's own start, heading and length (some periods have none).
      vec3 meteor(vec3 d) {
        float P = 7.0;
        float k = floor(uTime / P);
        float t = (uTime - k * P) / 0.85;
        if (t > 1.0 || h31(vec3(k, 1.7, 3.1)) > 0.72) return vec3(0.0);
        vec3 S = normalize(vec3(h31(vec3(k, 2.0, 0.0)) - 0.5, 0.3 + 0.55 * h31(vec3(k, 3.0, 0.0)), h31(vec3(k, 4.0, 0.0)) - 0.5));
        vec3 T = normalize(cross(S, vec3(h31(vec3(k, 5.0, 0.0)) - 0.5, -0.6, h31(vec3(k, 6.0, 0.0)) - 0.5)));
        vec3 N = cross(S, T);
        float L = 0.18 + 0.22 * h31(vec3(k, 7.0, 0.0));
        float head = L * t;
        float ang = atan(dot(d, T), dot(d, S));
        float off = abs(dot(d, N));
        float tail = 0.09;
        float along = clamp((ang - (head - tail)) / tail, 0.0, 1.0) * step(ang, head) * step(-0.02, ang);
        float life = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.75, 1.0, t));
        return vec3(0.9, 0.95, 1.0) * pow(along, 2.0) * smoothstep(0.0016, 0.0, off) * life * 2.2;
      }
      void main() {
        vec3 d = normalize(vD);
        float up = d.y;
        // The dome: blue-black overhead, a deeper blue lower down, a faint warm glow along the horizon (far towns, the last light).
        vec3 col = mix(vec3(0.018, 0.024, 0.05), vec3(0.004, 0.006, 0.016), smoothstep(0.0, 0.8, up));
        col += vec3(0.05, 0.04, 0.035) * exp(-max(up, 0.0) * 14.0);
        // The Milky Way: a band round a tilted great circle, dusty, with dark lanes.
        vec3 axis = normalize(vec3(0.35, 0.55, -0.76));
        float band = 1.0 - abs(dot(d, axis));
        float core = pow(band, 10.0);
        float dust = fbm(d * 5.0);
        float lanes = smoothstep(0.42, 0.7, fbm(d * 11.0 + 3.0));
        vec3 mw = mix(vec3(0.16, 0.15, 0.2), vec3(0.32, 0.27, 0.22), dust) * core * (0.45 + 0.9 * dust) * (1.0 - 0.75 * lanes * core);
        col += mw * 0.55;
        // Stars: more and brighter in the band.
        vec3 s = stars(d, 160.0, 0.08 + core * 0.2);
        #if HQ
        s += stars(d, 420.0, 0.05 + core * 0.25) * 0.6;
        #endif
        s += stars(d, 60.0, 0.025) * 1.5;
        col += s * smoothstep(-0.02, 0.12, up);
        col += meteor(d) * smoothstep(0.02, 0.15, up);
        // The moon: low and full, a soft halo round it.
        vec3 md = normalize(vec3(-0.55, 0.42, 0.72));
        float mc = dot(d, md);
        float disc = smoothstep(0.99955, 0.9997, mc);
        col += vec3(0.88, 0.89, 0.84) * disc * (0.82 + 0.18 * n3(d * 900.0));
        col += vec3(0.14, 0.16, 0.22) * pow(max(mc, 0.0), 180.0) + vec3(0.03, 0.035, 0.05) * pow(max(mc, 0.0), 12.0);
        // Lightning: the clouds lit round the strike, and a little everywhere (dimming the stars).
        if (uFlash > 0.0) {
          float near = pow(max(dot(d, uFlashDir), 0.0), 5.0);
          float cloud = 0.55 + 0.45 * fbm(d * 7.0 + 11.0);
          col = col * (1.0 - 0.5 * uFlash) + vec3(0.32, 0.36, 0.5) * uFlash * (near * 1.4 + 0.12) * cloud * smoothstep(-0.05, 0.25, up);
        }
        // Below the horizon: the dark ground's own glow (the fog takes over there).
        col = mix(col, vec3(0.012, 0.012, 0.016), smoothstep(0.0, -0.08, up));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, m);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.name = "night-sky";
  return mesh;
}
