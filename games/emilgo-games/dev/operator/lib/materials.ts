// Dev only (operator bake): the operator's materials, procedural in the rest pose (the geometry's
// own `position` is the bind pose, so a pattern stays glued to the cloth as it moves). Each is a
// MeshPhysicalMaterial with a surface function injected: colour, roughness, metalness, and a
// height whose screen derivatives bend the normal (no texture seams, sharp in close-ups). For the
// game these get baked to maps (step 7).
import { CanvasTexture, Color, DoubleSide, MeshPhysicalMaterial, SRGBColorSpace, Vector3, type Material } from "three";
import { EYES, P, REST } from "./sdf";
import type { Mat } from "./form";

const COMMON = /* glsl */ `
varying vec3 vBind; varying float vZone; varying vec2 vUvM;
float gH; vec3 gCol; float gRough; float gMetal; float gEmit = 0.0; float gAlpha = 1.0;
uniform float uPaint; uniform float uGlow; uniform vec3 uCore;
float hash3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash3(i), hash3(i+vec3(1,0,0)), f.x), mix(hash3(i+vec3(0,1,0)), hash3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i+vec3(0,0,1)), hash3(i+vec3(1,0,1)), f.x), mix(hash3(i+vec3(0,1,1)), hash3(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*vnoise(p); p *= 2.03; a *= 0.5; } return s; }
float fade(float ph){ return 1.0 - smoothstep(0.14, 0.42, fwidth(ph)); }
float rib(float ph){ return sqrt(abs(sin(3.14159265*ph))) * fade(ph); }
float line(float d, float w){ return 1.0 - smoothstep(0.0, w, abs(d)); }
vec3 perturbH(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir){
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos)); vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN); vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
// leather grain: fine pebbling + creases
float grain(vec3 b){ return (vnoise(b*900.0) - 0.5)*0.35 + (fbm3(b*180.0) - 0.5)*0.5; }
const vec3 OX = vec3(0.105, 0.016, 0.013);
const vec3 OX_DARK = vec3(0.05, 0.008, 0.008);
const vec3 INDIGO = vec3(0.008, 0.009, 0.018);
const vec3 BRONZE = vec3(0.62, 0.38, 0.16);
const vec3 THREAD = vec3(0.36, 0.22, 0.1);
`;

const SURF: Record<string, string> = {
  // the bodysuit: torso (zone 0), sleeves (1), legs (2)
  suit: /* glsl */ `
  vec3 b = vBind; float ax = abs(b.x);
  float g = grain(b);
  float macro = fbm3(b*14.0);
  gMetal = 0.0;
  if (vZone < 0.5) {
    float ang = abs(atan(b.x, b.z));               // 0 at the front centre, pi at the spine
    float frontP = 1.0 - smoothstep(0.6, 0.64, ang);
    float backP = smoothstep(2.1, 2.14, ang);
    float sideP = 1.0 - frontP - backP;
    float phF = (b.y - 0.62*ax)/0.0072, phB = (b.y - 0.5*ax)/0.009, phS = b.y/0.011;
    float h = frontP*rib(phF) + backP*rib(phB) + sideP*(0.55 + 0.45*rib(phS));
    // seams: front/side and side/back panels, under the bust, the waist; stitches beside them
    float r = length(b.xz);
    float d1 = (ang - 0.62)*r, d2 = (ang - 2.12)*r, d3 = b.y - 1.172, d4 = b.y - 0.998;
    float seam = max(max(line(d1, 0.0022), line(d2, 0.0022)), max(line(d3, 0.002)*frontP, line(d4, 0.0022)));
    float st = fract(b.y/0.0042) < 0.55 ? 1.0 : 0.0;
    float stx = fract(b.x/0.0042) < 0.55 ? 1.0 : 0.0;
    float stitch = max(max(line(abs(d1) - 0.0048, 0.0009)*st, line(abs(d2) - 0.0048, 0.0009)*st),
                       max(line(abs(d3) - 0.0045, 0.0009)*stx*frontP, line(abs(d4) - 0.0048, 0.0009)*stx));
    h = h*(1.0 - seam) - seam*0.4 + stitch*0.3;
    vec3 base = mix(OX, INDIGO, sideP);
    gCol = base*(0.72 + 0.5*h)*(0.85 + 0.3*macro);
    gCol = mix(gCol, THREAD, stitch*0.85);
    gRough = mix(0.5, 0.38, h) + g*0.06;
    gH = h*0.9 + g*0.18;
  } else if (vZone < 1.5) {
    // sleeves: a spiral of ribbed oxblood leather, bronze piping, a woven indigo band
    float ph = (vUvM.y + vUvM.x*0.55)/0.075;
    float f = fract(ph);
    float leather = 1.0 - step(0.62, f);
    float pipe = line(f - 0.64, 0.018) + line(f - 0.975, 0.018);
    float weave = step(0.66, f)*(1.0 - step(0.955, f));
    float uu = (vUvM.x - vUvM.y*0.55)/0.0045, vv = ph*0.075/0.0045;
    float wv = 0.5 + 0.5*sin(3.14159*uu)*sin(3.14159*vv)*fade(uu);
    float h = leather*rib(ph*0.075/0.0062)*0.8 + weave*(0.35 + 0.4*wv) + pipe*1.1;
    gCol = leather*OX*(0.7 + 0.5*h) + weave*mix(INDIGO, OX_DARK, 0.35)*(0.6 + 0.8*wv);
    gCol = mix(gCol, BRONZE, clamp(pipe, 0.0, 1.0));
    gCol *= 0.85 + 0.3*macro;
    gMetal = clamp(pipe, 0.0, 1.0);
    gRough = mix(mix(0.48, 0.62, weave), 0.3, clamp(pipe, 0.0, 1.0)) + g*0.05;
    gH = h + g*0.15;
  } else {
    // legs: indigo-black leather, diamond quilting with stitched grooves
    float q1 = (vUvM.x + vUvM.y*0.8)/0.026, q2 = (vUvM.x - vUvM.y*0.8)/0.026;
    float d = min(min(fract(q1), 1.0 - fract(q1)), min(fract(q2), 1.0 - fract(q2)));
    float h = smoothstep(0.0, 0.3, d)*fade(q1);
    float stitch = line(d - 0.05, 0.012)*(fract((q1 + q2)*6.0) < 0.5 ? 1.0 : 0.0)*fade(q1);
    gCol = INDIGO*(0.6 + 0.8*h)*(0.85 + 0.3*macro);
    gCol = mix(gCol, THREAD*0.5, stitch*0.6);
    gRough = mix(0.55, 0.4, h) + g*0.05;
    gH = h*0.8 + g*0.15 + stitch*0.1;
  }
  `,
  // knee boots: polished dark leather, creased at the ankle, a stitched cuff, a sole and welt
  boot: /* glsl */ `
  vec3 b = vBind; float g = grain(b);
  float macro = fbm3(b*10.0);
  float crease = smoothstep(0.08, 0.1, b.y)*(1.0 - smoothstep(0.15, 0.17, b.y)) * (0.5 + 0.5*sin(b.y/0.0065 + fbm3(b*40.0)*6.0));
  float cuffY = ${(REST.shinL.y - (REST.shinL.y - REST.footL.y) * 0.06).toFixed(4)};
  float cuff = smoothstep(cuffY - 0.04, cuffY - 0.038, b.y);
  float cuffSeam = line(b.y - (cuffY - 0.039), 0.0016);
  float cuffStitch = line(b.y - (cuffY - 0.045), 0.0008)*(fract(atan(b.x - sign(b.x)*0.09, b.z)*40.0) < 0.5 ? 1.0 : 0.0);
  float sole = 1.0 - smoothstep(0.011, 0.013, b.y);
  float welt = line(b.y - 0.016, 0.0015);
  gCol = mix(vec3(0.016, 0.01, 0.008), vec3(0.03, 0.017, 0.012), macro);
  gCol = mix(gCol, INDIGO, cuff*0.6);
  gCol = mix(gCol, THREAD, cuffStitch*0.8);
  gCol = mix(gCol, vec3(0.006), sole);
  gRough = 0.3 + g*0.08 + crease*0.1 + sole*0.5 + cuff*0.12;
  gMetal = 0.0;
  gH = g*0.25 - crease*0.35 - cuffSeam*0.6 + cuffStitch*0.3 - welt*0.6;
  `,
  // gloves: soft black leather, finer grain
  glove: /* glsl */ `
  vec3 b = vBind; float g = (vnoise(b*1400.0) - 0.5)*0.4 + (fbm3(b*260.0) - 0.5)*0.5;
  gCol = vec3(0.012, 0.011, 0.011)*(0.9 + 0.3*fbm3(b*30.0));
  gRough = 0.42 + g*0.08;
  gMetal = 0.0;
  gH = g*0.3;
  `,
  // the skin: deep brown, pores, darker round the eyes, shaved-scalp stubble, brows
  skin: /* glsl */ `
  vec3 b = vBind; float ax = abs(b.x);
  const float HY = ${P.headY.toFixed(4)};
  vec3 eL = vec3(${EYES[0].map((x) => x.toFixed(4)).join(",")}), eR = vec3(${EYES[1].map((x) => x.toFixed(4)).join(",")});
  float m = fbm3(b*32.0);
  vec3 base = vec3(0.07, 0.032, 0.02);
  gCol = base*(0.86 + 0.28*m);
  float de = min(length(b - eL), length(b - eR));
  gCol *= mix(0.7, 1.0, smoothstep(0.011, 0.028, de));
  // warmth on the cheeks and nose
  gCol = mix(gCol, gCol*vec3(1.18, 0.95, 0.9), smoothstep(0.03, 0.0, length(vec2(ax - 0.04, b.y - (HY - 0.02))))*0.6);
  // the shaved scalp: a hairline from the forehead back to the nape, the stubble's shadow and dots
  float hair = HY + 0.058 - max(0.0, 0.072 - b.z)*0.7 + 0.008*smoothstep(0.03, 0.06, ax)*step(0.0, b.z);
  float scalp = smoothstep(-0.004, 0.006, b.y - hair) * (1.0 - smoothstep(0.065, 0.08, ax)*step(b.y, HY + 0.02));
  vec3 c = b*1900.0;
  float dotv = step(0.5, hash3(floor(c)))*(1.0 - smoothstep(0.18, 0.32, length(fract(c) - 0.5)))*fade(c.x);
  gCol *= mix(1.0, 0.8, scalp);
  gCol *= 1.0 - 0.45*dotv*scalp;
  // brows: an arch each side, strands along it
  float arch = HY + 0.0275 + 0.0045*cos((ax - 0.034)/0.02*1.3) - 0.002*smoothstep(0.03, 0.05, ax);
  float browW = mix(0.0032, 0.0014, smoothstep(0.016, 0.05, ax));
  float brow = (1.0 - smoothstep(browW*0.6, browW, abs(b.y - arch)))*smoothstep(0.011, 0.016, ax)*(1.0 - smoothstep(0.047, 0.053, ax))*step(0.05, b.z);
  float strand = smoothstep(0.35, 0.65, vnoise(vec3(b.x*420.0, b.y*2600.0, b.z*420.0)));
  gCol = mix(gCol, vec3(0.006, 0.0045, 0.004), brow*(0.55 + 0.45*strand));
  // uli in white nzu chalk: a row of dots arching above each brow, three down the brow's centre,
  // a fine line along each temple; matte. (uPaint scales it; the mythic levels make it glow.)
  float above = b.y - (arch + 0.0105 - 0.004*smoothstep(0.03, 0.06, ax));
  float dl = fract(ax/0.0058 + 0.5) - 0.5;
  float dotRow = (1.0 - smoothstep(0.0012, 0.0018, length(vec2(dl*0.0058, above))))*smoothstep(0.008, 0.012, ax)*(1.0 - smoothstep(0.05, 0.054, ax))*step(0.05, b.z);
  float mid = 0.0;
  for (int k = 0; k < 3; k++) mid = max(mid, 1.0 - smoothstep(0.0011, 0.0017, length(vec2(b.x, b.y - (HY + 0.032 + float(k)*0.0055)))));
  mid *= step(0.06, b.z);
  float temple = line(length(vec2(ax - 0.058, (b.y - (HY + 0.01))*0.7)) - 0.012, 0.0006)*step(0.0, b.z)*step(HY - 0.004, b.y)*(1.0 - step(HY + 0.03, b.y));
  float uli = max(dotRow, mid)*uPaint;
  gCol = mix(gCol, vec3(0.62, 0.6, 0.56), uli*0.9);
  gEmit = uli;
  // lips (under the veil)
  float lip = smoothstep(0.012, 0.004, length(vec2(b.x*0.45, b.y - (HY - 0.056))))*step(0.07, b.z);
  gCol = mix(gCol, gCol*vec3(0.75, 0.6, 0.6), lip);
  float pores = (vnoise(b*1500.0) - 0.5)*fade(b.x*1500.0);
  float tz = smoothstep(0.025, 0.0, ax)*smoothstep(HY - 0.04, HY + 0.02, b.y);
  gRough = 0.5 - 0.1*tz + pores*0.12 - 0.05*brow + 0.06*scalp + 0.35*uli;
  gMetal = 0.0;
  gH = pores*0.25 + (fbm3(b*240.0) - 0.5)*0.25 + dotv*scalp*0.1 + brow*strand*0.15;
  `,
  // neck rings, wrist coils: polished gold, faintly hammered
  gold: /* glsl */ `
  vec3 b = vBind;
  float hm = vnoise(b*240.0) + 0.5*vnoise(b*520.0);
  gCol = vec3(0.86, 0.6, 0.24)*(0.92 + 0.12*fbm3(b*40.0));
  gRough = 0.2 + 0.06*hm;
  gMetal = 1.0;
  gH = hm*0.35;
  `,
  // pauldrons, plates, vambraces: aged bronze, engraved bands and zigzags with patina in the cuts;
  // studs and the buckle (zone 12): polished
  bronze: /* glsl */ `
  vec3 b = vBind;
  float U = vUvM.x, V = vUvM.y;
  float hm = vnoise(b*300.0);
  float wear = fbm3(b*60.0);
  if (vZone > 11.5) {
    gCol = vec3(0.66, 0.43, 0.2)*(0.9 + 0.2*wear);
    gRough = 0.24 + 0.08*hm;
    gMetal = 1.0;
    gH = hm*0.2;
  } else {
    float band = fract(V/0.028);
    float lines = max(line(band, 0.035), line(band - 1.0, 0.035));
    float zz = abs(fract(U/0.014) - 0.5)*2.0;
    float zig = line(band - (0.25 + 0.5*zz), 0.05);
    float odd = mod(floor(V/0.028), 2.0);
    vec2 dc = fract(vec2(U/0.007, band*4.0)) - 0.5;
    float dots = (1.0 - odd)*(1.0 - smoothstep(0.16, 0.24, length(dc*vec2(1.0, 0.7))))*step(0.12, band)*step(band, 0.88)*0.0;
    float engr = max(max(lines, zig*odd), dots)*fade(U/0.007);
    vec3 bronze = vec3(0.56, 0.35, 0.16)*(0.85 + 0.3*wear);
    gCol = mix(bronze, vec3(0.05, 0.045, 0.025), engr*0.85);
    gRough = 0.3 + 0.3*engr + 0.12*wear;
    gMetal = 1.0 - 0.5*engr;
    gH = -engr*0.7 + hm*0.12;
  }
  `,
  // harness and belt: indigo-black leather, stitched along both edges
  strap: /* glsl */ `
  vec3 b = vBind; float g = grain(b);
  float U = vUvM.x, V = vUvM.y;
  bool belt = b.y < 1.033;
  float across = belt ? V : U, along = belt ? U : V, wdt = belt ? 0.048 : 0.026;
  float st = (fract(along/0.0045) < 0.55 ? 1.0 : 0.0)*fade(along/0.0045);
  float stitch = max(line(across - 0.0035, 0.0007), line(across - (wdt - 0.0035), 0.0007))*st;
  float edge = max(line(across, 0.0015), line(across - wdt, 0.0015));
  gCol = vec3(0.012, 0.012, 0.02)*(0.85 + 0.3*fbm3(b*30.0));
  gCol = mix(gCol, THREAD, stitch*0.8);
  gRough = 0.45 + g*0.06 + edge*0.1;
  gMetal = 0.0;
  gH = g*0.3 + stitch*0.4 - edge*0.3;
  `,
  // the beadwork: glass seed beads in chevron bands (ochre, black, white, indigo, oxblood, gold),
  // each band outlined in black, a leather border round the panel
  beads: /* glsl */ `
  vec3 b = vBind;
  float U = vUvM.x, V = vUvM.y;
  float bs = 0.0042;
  float row = floor(V/bs);
  float sh = mod(row, 2.0)*0.5;
  float col = floor(U/bs + sh);
  vec2 cell = vec2((col + 0.5 - sh)*bs, (row + 0.5)*bs);
  vec2 d = (vec2(U, V) - cell)/bs;
  float dome = sqrt(max(0.0, 1.0 - dot(d, d)*3.2));
  float c = cell.y - abs(cell.x - 0.055)*1.0;
  float k = mod(floor(c/(bs*3.0)), 8.0);
  vec3 pal = k < 0.5 ? vec3(0.42, 0.22, 0.03) : k < 1.5 ? vec3(0.008) : k < 2.5 ? vec3(0.7, 0.66, 0.58) : k < 3.5 ? vec3(0.008) :
             k < 4.5 ? vec3(0.015, 0.025, 0.11) : k < 5.5 ? vec3(0.008) : k < 6.5 ? vec3(0.16, 0.015, 0.012) : vec3(0.75, 0.5, 0.18);
  float metal = k > 6.5 ? 1.0 : 0.0;
  float border = 1.0 - step(0.007, U)*step(U, 0.103);
  float f = fade(U/bs);
  gCol = mix(pal*(0.75 + 0.35*dome), vec3(0.012, 0.012, 0.02), border);
  gRough = mix(mix(0.22, 0.5, 1.0 - dome), 0.45, border);
  gMetal = metal*(1.0 - border);
  gH = mix(dome*f, grain(b)*0.3, border);
  `,
  // hip flaps: umber leather with a tooled border and a stitched hem
  flap: /* glsl */ `
  vec3 b = vBind; float g = grain(b);
  float U = vUvM.x, V = vUvM.y;
  float tool = max(max(line(U - 0.009, 0.0012), line(U - 0.191, 0.0012)), line(V - 0.388, 0.0012));
  float tool2 = max(max(line(U - 0.014, 0.0008), line(U - 0.186, 0.0008)), line(V - 0.382, 0.0008));
  float st = (fract((U + V)/0.0045) < 0.55 ? 1.0 : 0.0);
  float hem = line(V - 0.395, 0.0007)*st;
  gCol = vec3(0.085, 0.04, 0.02)*(0.75 + 0.5*fbm3(b*16.0));
  gCol *= 1.0 - 0.45*max(tool, tool2);
  gCol = mix(gCol, THREAD, hem*0.8);
  gRough = 0.55 + g*0.08;
  gMetal = 0.0;
  gH = g*0.4 - tool*0.6 - tool2*0.4 + hem*0.3;
  `,
  // the veil: strands of seed beads (pearl white, gold every fifth) on fine threads, a gold bead
  // band along the top, the hem beaded denser in gold chevrons; gaps cut out
  veil: /* glsl */ `
  float U = vUvM.x, V = vUvM.y;
  float sp = 0.0027, bl = 0.0029;
  float sU = U/sp;
  float si = floor(sU);
  float su = fract(sU) - 0.5;
  float vv = V/bl + hash3(vec3(si, 1.0, 7.0))*0.6;
  float bi = floor(vv);
  float bv = fract(vv) - 0.5;
  float bead = 1.0 - smoothstep(0.32, 0.42, length(vec2(su*1.1, bv)));
  float thread = (1.0 - smoothstep(0.05, 0.1, abs(su)));
  float band = 1.0 - step(0.007, V);
  float far = smoothstep(0.35, 0.8, fwidth(sU));
  float cov = max(max(bead, thread*0.6), band);
  float hashv = hash3(vec3(gl_FragCoord.xy, 3.0));
  gAlpha = mix(smoothstep(0.35, 0.65, cov), 0.55, far);
  bool gold = mod(bi, 5.0) < 0.5 || band > 0.5;
  float chev = step(abs(fract((V + abs(U - 0.13)*0.6)/0.012) - 0.5), 0.18)*smoothstep(0.075, 0.085, V);
  gold = gold || chev > 0.5;
  gCol = gold ? vec3(0.85, 0.56, 0.18) : vec3(0.8, 0.77, 0.72);
  gCol *= 0.7 + 0.45*max(bead, band);
  gMetal = gold ? 0.75 : 0.0;
  gRough = gold ? 0.25 : 0.18;
  gH = bead*0.8;
  `,
  // the spear's shaft: ebony, a long fine grain, oiled
  wood: /* glsl */ `
  vec3 b = vBind;
  float gr = fbm3(vec3(b.x*900.0, b.y*900.0, b.z*14.0));
  float rings = 0.5 + 0.5*sin(gr*18.0);
  gCol = mix(vec3(0.018, 0.009, 0.005), vec3(0.06, 0.03, 0.014), rings*0.6 + gr*0.3);
  gRough = 0.36 + 0.12*gr;
  gMetal = 0.0;
  gH = rings*0.25;
  `,
  // the blade: dark forged iron, hammer marks, the edges ground bright
  iron: /* glsl */ `
  vec3 b = vBind;
  float across = abs(vUvM.x - 0.04);
  float hw = 0.034*pow(sin(3.14159*pow(clamp(vUvM.y/0.4, 0.0, 1.0), 0.72)), 0.9) + 0.0015;
  float edge = smoothstep(hw - 0.009, hw - 0.004, across);
  float hm = vnoise(b*380.0) + 0.5*vnoise(b*900.0);
  gCol = mix(vec3(0.05, 0.048, 0.046)*(0.7 + 0.5*hm), vec3(0.62, 0.62, 0.6), edge);
  gRough = mix(0.45 + 0.1*hm, 0.16, edge);
  gMetal = 1.0;
  gH = hm*0.35*(1.0 - edge);
  `,
};

function inject(m: MeshPhysicalMaterial, body: string): MeshPhysicalMaterial {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPaint = UNI.uPaint;
    sh.uniforms.uGlow = UNI.uGlow;
    sh.uniforms.uCore = UNI.uCore;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float zone; varying vec3 vBind; varying float vZone; varying vec2 vUvM;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position; vZone = zone; vUvM = uv;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n" + COMMON)
      .replace("#include <color_fragment>", "#include <color_fragment>\n{" + body + "}\ndiffuseColor.rgb = gCol;\n#ifdef A2C\ndiffuseColor.a = gAlpha;\n#else\nif (gAlpha < 0.5) discard;\n#endif")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uCore * gEmit * uGlow;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(gRough, 0.04, 1.0);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = perturbH(-vViewPosition, normal, vec2(dFdx(gH), dFdy(gH))*BUMP, faceDirection);");
    sh.fragmentShader = "#define BUMP " + (m.userData.bump ?? 1).toFixed(2) + "\n" + (m.alphaToCoverage ? "#define A2C\n" : "") + sh.fragmentShader;
  };
  m.customProgramCacheKey = () => body.length + ":" + m.userData.bump;
  return m;
}

function eyeTex(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e4ddd2";
  g.fillRect(0, 0, 512, 512);
  // veins toward the edge
  g.strokeStyle = "rgba(150,60,50,0.25)";
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    g.beginPath();
    g.moveTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250);
    g.quadraticCurveTo(256 + Math.cos(a + 0.2) * 200, 256 + Math.sin(a + 0.2) * 200, 256 + Math.cos(a) * 160, 256 + Math.sin(a) * 160);
    g.stroke();
  }
  const R = 124;
  const r = g.createRadialGradient(256, 256, 10, 256, 256, R);
  r.addColorStop(0, "#020101");
  r.addColorStop(0.3, "#050302");
  r.addColorStop(0.33, "#4a2a14");
  r.addColorStop(0.7, "#2e1a0c");
  r.addColorStop(0.92, "#1a0f07");
  r.addColorStop(1, "#0b0705");
  g.fillStyle = r;
  g.beginPath();
  g.arc(256, 256, R, 0, Math.PI * 2);
  g.fill();
  // iris fibres
  for (let i = 0; i < 260; i++) {
    const a = (i / 260) * Math.PI * 2 + Math.random() * 0.02;
    g.strokeStyle = `rgba(${120 + Math.random() * 60},${70 + Math.random() * 30},${30},${0.15 + Math.random() * 0.2})`;
    g.beginPath();
    g.moveTo(256 + Math.cos(a) * R * 0.34, 256 + Math.sin(a) * R * 0.34);
    g.lineTo(256 + Math.cos(a) * R * (0.8 + Math.random() * 0.18), 256 + Math.sin(a) * R * (0.8 + Math.random() * 0.18));
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Shared knobs: uli paint on/off, glow strength (the mythic levels), the core's colour. */
export const UNI = { uPaint: { value: 1 }, uGlow: { value: 0 }, uCore: { value: new Color(0xffd27a) } };

export function makeMaterials(): Record<Mat, Material> {
  const suit = inject(new MeshPhysicalMaterial({ sheen: 0.12, sheenColor: new Color(0x3a1410), sheenRoughness: 0.5, clearcoat: 0.05, clearcoatRoughness: 0.55, specularIntensity: 0.6 }), SURF.suit);
  const skin = inject(new MeshPhysicalMaterial({ sheen: 0.18, sheenColor: new Color(0x6a4030), sheenRoughness: 0.6, specularIntensity: 0.5, clearcoat: 0.06, clearcoatRoughness: 0.45 }), SURF.skin);
  skin.userData.bump = 0.6;
  const glove = inject(new MeshPhysicalMaterial({ clearcoat: 0.18, clearcoatRoughness: 0.45 }), SURF.glove);
  const boot = inject(new MeshPhysicalMaterial({ clearcoat: 0.35, clearcoatRoughness: 0.32, specularIntensity: 0.6 }), SURF.boot);
  const eye = new MeshPhysicalMaterial({ map: eyeTex(), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 });
  const gold = inject(new MeshPhysicalMaterial({ metalness: 1 }), SURF.gold);
  const bronze = inject(new MeshPhysicalMaterial({ metalness: 1 }), SURF.bronze);
  const strap = inject(new MeshPhysicalMaterial({ clearcoat: 0.12, clearcoatRoughness: 0.5, specularIntensity: 0.6 }), SURF.strap);
  const beads = inject(new MeshPhysicalMaterial({ clearcoat: 0.6, clearcoatRoughness: 0.15 }), SURF.beads);
  beads.userData.bump = 1.6;
  const flap = inject(new MeshPhysicalMaterial({ sheen: 0.1, sheenColor: new Color(0x4a2a14), specularIntensity: 0.55 }), SURF.flap);
  const veil = inject(new MeshPhysicalMaterial({ side: DoubleSide, clearcoat: 0.5, clearcoatRoughness: 0.1, alphaToCoverage: true }), SURF.veil);
  veil.userData.bump = 1.2;
  const wood = inject(new MeshPhysicalMaterial({ clearcoat: 0.15, clearcoatRoughness: 0.4, specularIntensity: 0.5 }), SURF.wood);
  const iron = inject(new MeshPhysicalMaterial({ metalness: 1 }), SURF.iron);
  return { suit, skin, glove, boot, eye, gold, bronze, strap, beads, flap, veil, wood, iron };
}

export const _v = new Vector3();
