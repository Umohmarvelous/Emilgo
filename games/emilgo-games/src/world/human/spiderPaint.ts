// The Black Spider's look (the default operator from 1 Dec 2026; tools/operator/spider.ts): his own texture on
// the near levels, and on the far ones (simplified welded: his texture's charts are too many and small to keep)
// the texture's colour per vertex. On top:
//   - the colourway (src/shop/kit.ts skins, jbwPaint.ts WAYS): his red (the spider on his chest, the eyes, the
//     hood's lining, the trims) becomes the colourway's accent, and the armour takes its tone; the accent glows a
//     little, as the eyes do;
//   - the mannequin: one clay grey (other players in the lobby rooms who haven't bought a body).
import { ImageLoader, type Material, SRGBColorSpace, Texture, type WebGLProgramParametersWithUniforms } from "three";

import type { PaintCtl } from "./jbwPaint";
import { spiderTextureUrl } from "./op";

let tex: Texture | null = null;
/** 1 once his texture has arrived: until then (a slow line) every level draws his colour per vertex, never black. */
const mapOn = { value: 0 };
/** His texture: one for every body, filled in when it arrives. */
export function spiderTexture(): Texture {
  if (tex) return tex;
  const t = (tex = new Texture());
  t.colorSpace = SRGBColorSpace;
  t.flipY = false; // (glTF's UVs: the image's top row at v = 0)
  void spiderTextureUrl().then((url) =>
    new ImageLoader().load(url, (img) => {
      t.image = img;
      t.needsUpdate = true;
      mapOn.value = 1;
    }),
  );
  return t;
}

/** Paint `mat` (the tier's own: Lambert or Standard, with `map` set to spiderTexture()). */
export function spiderPaint<M extends Material>(mat: M): { mat: M; hook: (sh: WebGLProgramParametersWithUniforms) => void } & PaintCtl {
  const way = { value: 0 }, mann = { value: 0 }, hair = { value: 1 }, spear = { value: 1 };
  const hook = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uWay = way;
    sh.uniforms.uMann = mann;
    sh.uniforms.uMapOn = mapOn;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 _col; attribute float _tex; varying vec3 vCol; varying float vTex;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCol = _col; vTex = _tex;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vCol; varying float vTex; uniform float uWay; uniform float uMann; uniform float uMapOn;
// colourways (jbwPaint.ts WAYS): his accent in place of the red, the armour's tone, how much the accent glows
const vec3 ACC[7] = vec3[7](vec3(0.0), vec3(0.32, 0.08, 1.0), vec3(0.02, 0.75, 0.42), vec3(0.8, 0.86, 0.95), vec3(1.0, 0.66, 0.12), vec3(1.0, 0.58, 0.1), vec3(1.0, 0.03, 0.015));
const vec3 TONE[7] = vec3[7](vec3(1.0), vec3(0.85, 0.82, 1.0), vec3(0.85, 1.0, 0.95), vec3(3.2, 3.3, 3.5), vec3(1.15, 1.0, 0.8), vec3(0.8, 0.78, 0.75), vec3(1.1, 0.8, 0.8));
const float GLOW[7] = float[7](0.35, 0.5, 0.45, 0.25, 0.45, 0.5, 0.7);
float gAcc; vec3 gAccC;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  int WY = int(uWay + 0.5);
  // the far levels: the colour per vertex (the texture's, averaged), not the texture
  vec3 c = mix(vCol*vCol, diffuseColor.rgb, vTex*uMapOn);
  // his red: strong red, little green or blue
  float red = smoothstep(0.05, 0.25, c.r - max(c.g, c.b)*1.6) * step(0.035, c.r);
  vec3 acc = WY == 0 ? c : ACC[WY]*max(c.r, 0.05)*1.15;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 base = WY == 0 ? c : min(c*TONE[WY], vec3(1.0));
  if (WY == 3) base = vec3(lum)*TONE[3]; // ash: pale grey, the colour gone
  c = mix(base, acc, red);
  gAcc = red*GLOW[WY]; gAccC = WY == 0 ? c : ACC[WY];
  if (uMann > 0.5) { c = vec3(0.34, 0.35, 0.37)*(0.85 + 0.6*lum); gAcc = 0.0; }
  diffuseColor.rgb = c;
}`,
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += gAccC*gAcc*0.6;");
  };
  mat.onBeforeCompile = hook;
  return { mat, hook, way, mann, hair, spear };
}
