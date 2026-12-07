// v10 (row 2): the glyphs. The owner's four reveals, one per event, after Doctor Strange's sorcery and the Eternals'
// golden linework, drawn by shaders (no textures), electric rather than soft:
//
//   1 Mandala     the shield, the guide arrows, every general glyph: burns itself round from a white-hot point like a
//                 welding arc, sparks spitting off it and bouncing, electricity crawling the rings
//   2 Celestial   a treasure rising out of its chest, the portal: a cyan-and-gold spiral of constellations, a heartbeat,
//                 a pillar of light with living filaments
//   3 Ancestral   the drop-in (and the mythic operator's): magma patterns rising from the centre, cooling to gold, heavy arcs
//   4 Shatter     the world's edge, the winner: there at once, spinning violently, forked lightning, a burst of sparks
//
// Plus the guide arrows: glyph chevrons burning into the ground one after another, a pulse running along them, laid
// over the terrain (the way back into the zone today; the edge and the objectives later).
//
// Cost: a glyph is 1 draw (+3 orbit rings on Medium and up, +1 pillar for Celestial); all sparks are 1 draw; the
// arrows 1. At most 4 glyphs at once (an older one gives way). No light is added (a new light recompiles every lit
// material): the ground's glow is in the glyph's own shader. Low: no orbit rings, no bolts, a third of the sparks.
// Nothing allocated per frame.

import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";

import type { Tier } from "../graphics/tiers";

export type GlyphKind = 1 | 2 | 3 | 4;

/** Each concept's two colours, how long it stays, its size on the ground (m). */
const KIND: Record<GlyphKind, { a: [number, number, number]; b: [number, number, number]; spark: [number, number, number]; life: number; size: number }> = {
// 7 Dec 2026 (the owner: "the glyph sfx and visuals [should] stay more longer time on the screen ... it should slow
// down when appearing and when closing"): every glyph lasts about twice as long, draws itself in at SLOW of its old
// pace, and eases out over FADE (was 3.2–4.6 s, drawn at full speed, gone in 0.7 s).
  1: { a: [1.0, 0.62, 0.16], b: [1.0, 0.82, 0.35], spark: [1, 0.7, 0.3], life: 6.5, size: 5.2 },
  2: { a: [0.35, 0.92, 1.0], b: [1.0, 0.8, 0.35], spark: [0.55, 0.9, 1], life: 8, size: 5.6 },
  3: { a: [1.0, 0.7, 0.18], b: [0.95, 0.45, 0.1], spark: [1, 0.45, 0.12], life: 7, size: 5.6 },
  4: { a: [0.92, 0.94, 1.0], b: [0.7, 0.55, 1.0], spark: [0.8, 0.75, 1], life: 6.5, size: 6.4 },
};
const MAX = 4;
const SPARKS = [80, 160, 260] as const;
const FADE = 1.6;
/** The reveal's pace against the old one (the shaders and the sparks run on this slowed clock). */
const SLOW = 0.6;
/** Eased 0 → 1. */
const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
/** The plane spans ±K in the shader's units (the glyph's rim is at 1). */
const K = 2.4;

const NOISE = /* glsl */ `
#define PI 3.14159265
float h1(float n){return fract(sin(n)*43758.5453);}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p*=2.03;a*=.5;}return s;}
vec2 rot(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
`;

const UV_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;

const GLYPH_FRAG = NOISE + /* glsl */ `
varying vec2 vUv; uniform float uT,uMode,uKind,uFl,uFade,uTier; uniform vec3 uA,uB;
float seg(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);return length(pa-ba*h);}
float ngon(vec2 p,float n,float R){float a=atan(p.y,p.x),s=2.*PI/n;a=mod(a+s*.5,s)-s*.5;return length(p)*cos(a)-R*cos(s*.5);}
// a stroke glyph per id: spines, bars, rings, hooks (Nsibidi/Adinkra-like, never a real word)
float rune(vec2 q,float id){
  float a=h1(id*1.7),b=h1(id*3.1),c=h1(id*5.3),d=h1(id*7.9),r=1e3;
  if(a>.2) r=min(r,seg(q,vec2(0,-.8),vec2(0,.8)));
  if(b>.45) r=min(r,seg(q,vec2(-.55,.35),vec2(.55,.35)));
  if(c>.5) r=min(r,seg(q,vec2(-.4,-.4),vec2(.4,-.4)));
  if(d>.6) r=min(r,abs(length(q)-.42));
  if(d<.28) r=min(r,abs(length(q-vec2(0,.42))-.28));
  if(c<.3) r=min(r,seg(q,vec2(-.6,-.7),vec2(.6,.7)));
  if(b<.2) r=min(r,seg(q,vec2(-.6,.7),vec2(.6,-.7)));
  if(a<.2) r=min(r,min(seg(q,vec2(-.5,-.8),vec2(0,.8)),seg(q,vec2(.5,-.8),vec2(0,.8))));
  return r;
}
float ln(float d,float w){return smoothstep(w,w*.25,abs(d));}
float gw(float d,float w){return exp(-abs(d)/(w*3.5));}
// electricity: a ring whose radius crackles (noise on the unit circle, so no seam), stepped in time like a real arc
vec2 arcR(vec2 p,float R0,float amp,float sd,float tq){
  vec2 dir=p/max(length(p),1e-3);
  float n=fbm(dir*2.6+vec2(tq*7.3+sd,sd*3.))-.5; n+=.5*(vn(dir*11.+vec2(sd,tq*23.))-.5);
  float d=abs(length(p)-R0-n*amp);
  return vec2(smoothstep(.011,.002,d),exp(-d*40.));
}
// a bolt leaping from the inner ring to the rim, pinned at both ends, jumping to a new place 7 times a second
vec2 bolt(vec2 p,float k,float t,float tq,float amp){
  float ph=t*7.+k*.37, sl=floor(ph);
  float a=h1(sl*1.3+k*11.)*2.*PI, on=step(.35,h1(sl*2.7+k*5.));
  vec2 q=rot(p,-a); float x=clamp((q.x-.4)/.58,0.,1.);
  float off=(fbm(vec2(q.x*6.,tq*11.+k*9.))-.5)*amp*sin(x*PI);
  float br=(fbm(vec2(q.x*9.+3.,tq*13.+k))-.5)*amp*1.4*smoothstep(.45,1.,x);
  float d=min(abs(q.y-off),abs(q.y-off-br)+.002);
  float m=on*step(.4,q.x)*step(q.x,.98)*pow(1.-fract(ph),1.5);
  return vec2(smoothstep(.011,.002,d),exp(-d*45.))*m;
}
float sweep(vec2 p,float prog,float dir,float off){float a=fract((atan(p.y,p.x)/(2.*PI)+.5)*dir+off);return smoothstep(prog,prog-.015,a);}
float tip(vec2 p,float prog,float dir,float off){float a=fract((atan(p.y,p.x)/(2.*PI)+.5)*dir+off);return exp(-abs(a-prog)*60.)*step(prog,.999);}
void main(){
  vec2 p=(vUv-.5)*${K.toFixed(1)}; float r=length(p), t=uT; float tq=floor(t*24.)/24.;
  float M=uMode;
  float prog=M<1.5?clamp((t-.3)/1.1,0.,1.):M<2.5?clamp((t-.5)/1.6,0.,1.):M<3.5?clamp((t-.7)/1.,0.,1.):clamp((t-.08)/.25,0.,1.);
  float spin=M<1.5?.35:M<2.5?.12:M<3.5?.05:.25+2.5*exp(-t*1.4);
  vec2 p1=rot(p,t*spin), p2=rot(p,-t*spin*1.5), p3=rot(p,t*spin*.6);
  float L=0., T=0.; float w=M>2.5&&M<3.5?.022:.011;
  float rings=ln(r-1.,w*1.3)+ln(r-.955,w*.6)+ln(r-.70,w)+ln(r-.655,w*.6)+ln(r-.40,w*.8)+ln(r-.12,w*.8);
  float ta=fract((atan(p1.y,p1.x)/(2.*PI)+.5)*96.);
  float ticks=ln(ta-.5,.09)*step(.965,r)*step(r,.995);
  float N=30., ang=(atan(p2.y,p2.x)/(2.*PI)+.5)*N, id=floor(ang);
  vec2 q=vec2((fract(ang)*2.-1.)*1.3,(r-.83)/.085);
  float band=ln(rune(q,id+uKind*31.),.13)*step(abs(q.y),1.1)*step(.4,h1(id*9.1+uKind)+.3);
  float N2=16., ang2=(atan(p3.y,p3.x)/(2.*PI)+.5)*N2, id2=floor(ang2);
  vec2 q2=vec2((fract(ang2)*2.-1.)*1.2,(r-.53)/.08);
  float band2=ln(rune(q2,id2*1.3+50.+uKind*17.),.14)*step(abs(q2.y),1.1);
  float star=ln(ngon(p1,4.,.66),w)+ln(ngon(rot(p1,PI*.25),4.,.66),w);
  float hexa=ln(ngon(p2,3.,.4),w)+ln(ngon(rot(p2,PI),3.,.4),w);
  float spokes=ln(fract((atan(p3.y,p3.x)/(2.*PI)+.5)*12.)-.5,.03/max(r,.05))*step(.12,r)*step(r,.4);
  if(M>1.5&&M<2.5){ // Celestial: constellations, not runes
    vec2 g=p2*9.; vec2 i=floor(g); vec2 o=vec2(h2(i),h2(i+3.));
    float s=smoothstep(.12,0.,length(fract(g)-o))*step(.6,h2(i+9.));
    band=max(band*.5,s*step(.72,r)*step(r,.94));
  }
  float pr=prog;
  if(M>1.5&&M<2.5) pr=clamp(prog*1.35-r*.35,0.,1.);
  if(M>2.5&&M<3.5) pr=smoothstep(r-.1,r+.05,prog*1.15)>0.?1.:0.;
  L+=rings*sweep(p1,pr,1.,0.);
  L+=ticks*sweep(p1,pr,-1.,.25);
  L+=band*sweep(p2,pr,1.,.5);
  L+=band2*sweep(p3,pr,-1.,.1);
  L+=star*sweep(p1,pr,1.,.75);
  L+=hexa*sweep(p2,pr,-1.,.6);
  L+=spokes*sweep(p3,pr,1.,.3);
  T=(rings+band)*tip(p1,pr,1.,0.)*(M<1.5?1.:.4);
  L=min(L,1.4);
  float G=(gw(r-1.,w*1.3)+gw(r-.70,w)+gw(r-.40,w*.8)+gw(r-.12,w))*sweep(p1,pr,1.,0.)
         +.6*(gw(ngon(p1,4.,.66),w)+gw(ngon(rot(p1,PI*.25),4.,.66),w))*sweep(p1,pr,1.,.75);
  float big=M>3.5?2.:M>2.5&&M<3.5?1.4:M>1.5&&M<2.5?.6:1.;
  vec2 dir=p/max(r,1e-3);
  float sect=smoothstep(.48,.7,vn(dir*2.2+vec2(tq*3.1,7.)));
  vec2 E=arcR(p,1.,.05*big,1.,tq)*sect;
  float drawn=smoothstep(.55,1.,prog);
  if(uTier>.5){ // Medium and up: the middle ring's arcs and the bolts
    E+=arcR(p,.70,.04*big,4.,tq)*(1.-sect)*step(.45,vn(dir*3.+tq*2.))*.9;
    E+=(bolt(p,0.,t,tq,.2*big)+bolt(p,1.,t,tq,.2*big)+(M>3.5?bolt(p,2.,t,tq,.3)+bolt(p,3.,t,tq,.3):vec2(0)))*drawn*(M>1.5&&M<2.5?.5:1.);
  }
  E*=sweep(p1,pr,1.,0.)+drawn;
  float I=1.;
  if(M<1.5) I=.85+.3*vn(p*14.+t*9.);
  if(M>1.5&&M<2.5) I=.75+.6*pow(.5+.5*sin(t*2.6),10.);
  vec3 cA=uA, cB=uB;
  if(M>2.5&&M<3.5){ float cool=smoothstep(.8,2.2,t); cA=mix(vec3(1.,.18,.02),uA,cool); I=1.+.25*sin(t*4.+r*9.); }
  vec3 col=mix(cA,cB,step(.5,fract((r-.02)*2.4)));
  if(M>1.5&&M<2.5) col=mix(uA,uB,step(.6,r)*step(r,.97)+step(r,.42));
  vec3 white=vec3(1.,.97,.9);
  vec3 c=mix(col,white,clamp(L*L*.7,0.,1.))*L*I*2.3;
  c+=col*G*.5*I;
  vec3 eCol=M>3.5?vec3(.75,.7,1.):M>1.5&&M<2.5?vec3(.55,.9,1.):mix(cA,vec3(1.,.8,.45),.4);
  c+=(white*E.x*3.2+eCol*E.y*1.6)*(.6+.8*uFl);
  c+=white*T*4.;
  if(M<2.5&&prog>0.&&prog<1.){ // the welding point the sparks fly from
    float prr=M<1.5?prog:clamp(prog*1.35-.35,0.,1.);
    float an=(prr-.5)*2.*PI-t*spin; vec2 tp=vec2(cos(an),sin(an));
    float dd=length(p-tp);
    c+=white*(exp(-dd*dd*900.)*5.+exp(-dd*14.)*.5)*(.8+.4*uFl)+cA*exp(-dd*5.)*.35;
  }
  // the light the glyph throws on the ground round it, the halo, the ignition spark and the shockwave
  c+=col*(exp(-r*r*.9)*.22*smoothstep(0.,.6,t)*uFl+exp(-pow((r-.8)*2.6,2.))*.22*smoothstep(0.,1.,prog));
  float spark=exp(-r*r*120.)*exp(-pow(t-.12,2.)*60.)*(M<3.5?6.:2.);
  float wave=exp(-pow((r-t*(M>3.5?2.2:1.6))*14.,2.))*exp(-t*2.)*(M>3.5?3.:1.2);
  c+=vec3(1.,.85,.5)*spark+(M>3.5?vec3(.55,.35,1.):cA)*wave;
  gl_FragColor=vec4(c*smoothstep(1.18,1.06,r)*uFade,1.);
}`;

const ORBIT_FRAG = /* glsl */ `varying vec2 vUv; uniform float uT,uFl,uFade; uniform vec3 uA;
void main(){
  vec2 p=(vUv-.5)*2.2; float r=length(p); float a=fract(atan(p.y,p.x)/6.2831853+.5);
  float prog=clamp((uT-1.1)/1.1,0.,1.); float on=smoothstep(prog,prog-.02,a);
  float d=abs(r-.95), d2=abs(r-.9);
  float line=smoothstep(.007,.0015,d)+exp(-d*80.)*.45;
  float dash=smoothstep(.004,.001,d2)*step(.55,fract(a*64.));
  float f=fract(a*6.)-.5; vec2 q=vec2(f*r*1.047,r-.95); float node=exp(-dot(q,q)*5000.)*3.+exp(-length(q)*40.)*.5;
  vec3 c=(uA*(line+dash*.6)+vec3(1.,.96,.85)*node)*on*(1.3+.4*uFl);
  gl_FragColor=vec4(c*smoothstep(1.06,1.,r)*uFade,1.);
}`;

const PILLAR_FRAG = /* glsl */ `varying vec2 vUv; uniform float uT,uFade; void main(){
  float rise=smoothstep(0.,1.,(uT-1.7)*1.2); float y=vUv.y;
  float a=(1.-y)*(1.-y)*step(y,rise)*.16*(.75+.25*sin(uT*2.6));
  float fil=0.; for(int k=0;k<3;k++){ float x=fract(vUv.x*3.+float(k)*.13+.05*sin(y*22.+uT*7.+float(k)*2.)+uT*.04)-.5; fil+=exp(-x*x*2500.); }
  gl_FragColor=vec4((vec3(.45,.9,1.)*a+vec3(.8,.97,1.)*fil*a*2.)*1.3*uFade,1.); }`;

// The sparks: camera-facing streak quads, head white-hot, tail the glyph's colour.
const SPARK_VERT = /* glsl */ `attribute vec3 aHead,aTail,aCH,aCT; varying vec3 vC; varying float vY;
void main(){
  vec3 P=mix(aTail,aHead,position.x);
  vec3 d=aHead-aTail; vec3 v=normalize(cameraPosition-P);
  vec3 s=cross(d,v); float l=length(s); s=l>1e-6?s/l:vec3(0.,1.,0.);
  P+=s*position.y*mix(.006,.013,position.x);
  vC=mix(aCT,aCH,position.x); vY=position.y;
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
const SPARK_FRAG = /* glsl */ `varying vec3 vC; varying float vY; void main(){ gl_FragColor=vec4(vC*(1.-vY*vY)*1.4,1.); }`;

const ARROW_FRAG = /* glsl */ `varying vec2 vUv; uniform float uT,uFade; uniform vec3 uA;
float ln(float d,float w){return smoothstep(w,w*.25,abs(d));}
void main(){
  vec2 p=vec2(vUv.x*7.,(vUv.y-.5)*2.); float k=floor(p.x); vec2 q=vec2(fract(p.x)-.5,p.y);
  float chev=ln(abs(q.y)*.55+q.x-.05,.05)*step(abs(q.y),.8);
  float ring=ln(length(q)-.42,.02)+ln(length(q)-.36,.01);
  float a=atan(q.y,q.x); float tk=ln(fract(a/6.2831*24.)-.5,.12)*step(.44,length(q))*step(length(q),.48);
  float on=smoothstep(0.,.3,uT-k*.18);
  float pulse=exp(-pow(fract(uT*.45)*8.-k,2.)*1.5);
  float L=(chev*1.2+ring*.7+tk*.6)*on;
  vec3 c=mix(uA,vec3(1.,.97,.9),L*.5)*L*(1.2+2.*pulse);
  gl_FragColor=vec4(c*uFade,1.);
}`;

const additive = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, vertexShader = UV_VERT) =>
  new ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });

interface Slot {
  kind: GlyphKind;
  at: number;
  x: number;
  y: number;
  z: number;
  size: number;
  /** Standing (the shield, the portal): facing this yaw; null: on the ground. */
  stand: number | null;
  /** On the ground: a grid laid over the terrain (a flat quad would sink into any slope). */
  floor: Mesh;
  /** Standing: a flat disc (the same material). */
  disc: Mesh;
  orbits: Mesh[];
  pillar: Mesh;
  /** The last frame's time, for the one-shot bursts. */
  last: number;
  /** How long it lasts (the concept's own unless the cast said). */
  life: number;
  /** Seconds before it starts drawing (the shield waits for the gesture). */
  delay: number;
  /** A disc that goes with a body (the shield): where it is now, or false when the body's gone. */
  follow: ((out: { x: number; y: number; z: number; yaw: number }) => boolean) | null;
}

const _at = { x: 0, y: 0, z: 0, yaw: 0 };

interface Spark {
  p: Vector3;
  v: Vector3;
  life: number;
  max: number;
  floor: number;
  tint: [number, number, number];
}

export class Glyphs {
  readonly group = new Group();
  private readonly slots: Slot[] = [];
  private readonly live: Slot[] = [];
  private time = 0;
  private flicker = 1;
  // sparks
  private readonly sp: Spark[];
  private readonly spPos: Float32Array;
  private readonly spCol: Float32Array;
  private readonly spHead: InstancedInterleavedBuffer;
  private readonly spColBuf: InstancedInterleavedBuffer;
  private readonly sparkMesh: Mesh;
  private spI = 0;
  // arrows
  private readonly arrowMesh: Mesh;
  private readonly arrowMat: ShaderMaterial;
  private arrowOn = 0;
  private arrowT = 0;
  private readonly fwd = new Vector3();
  /** Frames left of the warm-up (every material drawn once, invisibly, so the first real cast doesn't stall). */
  private warm = 2;
  /** v11 (row 16): told of each glyph as it's cast (its sound: Sound.glyph), and of each spark burst. */
  onCast: ((kind: GlyphKind, x: number, y: number, z: number, scale: number, delay: number) => void) | null = null;
  onBurst: ((x: number, y: number, z: number) => void) | null = null;
  /** 7 Dec 2026: told as a glyph starts closing (its HUD power-down: Sound.glyphClose). */
  onClose: ((kind: GlyphKind, x: number, y: number, z: number) => void) | null = null;
  /** Where the guide arrows were laid (they stay put there until you're well past them). */
  private arrowAt: { x: number; z: number; fx: number; fz: number } | null = null;

  constructor(
    private readonly tier: Tier,
    /** The ground's height at a point (the arrows lie on it). */
    private readonly groundAt: (x: number, z: number) => number = () => 0,
  ) {
    const plane = new PlaneGeometry(1, 1);
    const DRAPE = tier === 0 ? 12 : 20;
    for (let i = 0; i < MAX; i++) {
      const u = () => ({ uT: { value: 0 }, uFade: { value: 1 }, uFl: { value: 1 }, uA: { value: new Color() } });
      const mat = additive(GLYPH_FRAG, { ...u(), uMode: { value: 1 }, uKind: { value: i }, uTier: { value: tier }, uB: { value: new Color() } });
      const fg = new PlaneGeometry(1, 1, DRAPE, DRAPE);
      (fg.attributes.position as BufferAttribute).setUsage(DynamicDrawUsage);
      const floor = new Mesh(fg, mat);
      const disc = new Mesh(plane, mat);
      const orbits = tier > 0 ? [0, 1, 2].map(() => new Mesh(plane, additive(ORBIT_FRAG, u()))) : [];
      const pillar = new Mesh(new CylinderGeometry(1, 1, 1, 48, 1, true), additive(PILLAR_FRAG, u()));
      for (const m of [floor, disc, ...orbits, pillar]) {
        m.frustumCulled = false;
        m.renderOrder = 4;
      }
      this.slots.push({ kind: 1, at: 0, x: 0, y: 0, z: 0, size: 1, stand: null, floor, disc, orbits, pillar, last: 0, life: 1, delay: 0, follow: null });
    }

    // Sparks: one instanced draw for all of them.
    const n = SPARKS[tier];
    this.sp = Array.from({ length: n }, () => ({ p: new Vector3(), v: new Vector3(), life: 0, max: 1, floor: 0, tint: [1, 1, 1] as [number, number, number] }));
    this.spPos = new Float32Array(n * 6);
    this.spCol = new Float32Array(n * 6);
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.spHead = new InstancedInterleavedBuffer(this.spPos, 6).setUsage(DynamicDrawUsage);
    this.spColBuf = new InstancedInterleavedBuffer(this.spCol, 6).setUsage(DynamicDrawUsage);
    g.setAttribute("aHead", new InterleavedBufferAttribute(this.spHead, 3, 0));
    g.setAttribute("aTail", new InterleavedBufferAttribute(this.spHead, 3, 3));
    g.setAttribute("aCH", new InterleavedBufferAttribute(this.spColBuf, 3, 0));
    g.setAttribute("aCT", new InterleavedBufferAttribute(this.spColBuf, 3, 3));
    g.instanceCount = n;
    this.sparkMesh = new Mesh(g, new ShaderMaterial({ vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 5;
    this.sparkMesh.visible = false;
    this.group.add(this.sparkMesh);

    // Guide arrows: a strip of 16 segments laid on the terrain, 10 m long, 1.9 m wide.
    const seg = 16;
    const ag = new PlaneGeometry(1, 1, seg, 1);
    (ag.attributes.position as BufferAttribute).setUsage(DynamicDrawUsage);
    this.arrowMat = additive(ARROW_FRAG, { uT: { value: 0 }, uFade: { value: 0 }, uA: { value: new Color(1, 0.72, 0.25) } });
    this.arrowMesh = new Mesh(ag, this.arrowMat);
    this.arrowMesh.frustumCulled = false;
    this.arrowMesh.renderOrder = 4;
    this.arrowMesh.visible = false;
    this.group.add(this.arrowMesh);

    // Warm-up: one of each material in the scene for the first frames, faded to nothing (the shaders compile while
    // the match loads, not mid-fight: the glyph's took ~1.5 s on a laptop).
    const w = this.slots[0];
    for (const m of [w.floor, w.disc, w.pillar, ...w.orbits]) {
      ((m.material as ShaderMaterial).uniforms.uFade as { value: number }).value = 0;
      this.group.add(m);
    }
    this.sparkMesh.visible = true;
    this.arrowMesh.visible = true;
  }

  /** How many glyphs are showing (tests, the dev page). */
  get count(): number {
    return this.live.length;
  }

  /**
   * Cast a glyph at (x, y, z): on the ground, or standing (`stand`: the yaw it faces, its centre at y). `scale`
   * multiplies the concept's size.
   */
  cast(
    kind: GlyphKind,
    x: number,
    y: number,
    z: number,
    o: { stand?: number; scale?: number; life?: number; delay?: number; follow?: Slot["follow"] } = {},
  ): void {
    this.onCast?.(kind, x, y, z, o.scale ?? 1, o.delay ?? 0);
    if (this.live.length >= MAX) this.retire(this.live[0]);
    const s = this.slots.find((k) => !this.live.includes(k))!;
    const K_ = KIND[kind];
    s.kind = kind;
    s.at = this.time;
    s.last = 0;
    s.delay = o.delay ?? 0;
    s.life = (o.life ?? K_.life) + s.delay;
    s.follow = o.follow ?? null;
    s.x = x;
    s.y = y;
    s.z = z;
    s.stand = o.stand ?? null;
    s.size = K_.size * (o.scale ?? 1) * (s.stand !== null ? 0.25 : 1);
    const fu = (s.floor.material as ShaderMaterial).uniforms;
    fu.uMode.value = kind;
    fu.uA.value.setRGB(...K_.a);
    fu.uB.value.setRGB(...K_.b);
    if (s.stand === null) {
      // Lay the grid over the ground (world coordinates; the shader reads only the UVs). `y` is where it was cast:
      // the ground is followed from there (no lower than it, so a chest's glyph never sinks under the chest).
      const pos = s.floor.geometry.attributes.position as BufferAttribute;
      const base = this.groundAt(x, z);
      const n = Math.round(Math.sqrt(pos.count));
      for (let i = 0; i < pos.count; i++) {
        // The grid's row-major order: x left to right, then rows top (v = 1) to bottom; the glyph's +v is world -z.
        const lx = (i % n) / (n - 1) - 0.5;
        const ly = 0.5 - Math.floor(i / n) / (n - 1);
        const gx = x + lx * s.size;
        const gz = z - ly * s.size;
        pos.setXYZ(i, gx, Math.max(y, y + this.groundAt(gx, gz) - base) + 0.08, gz);
      }
      pos.needsUpdate = true;
      s.floor.geometry.computeBoundingSphere();
    } else {
      s.disc.scale.set(s.size, s.size, 1);
      s.disc.rotation.set(0, s.stand, 0);
      s.disc.position.set(x, y, z);
    }
    for (const m of s.orbits) (m.material as ShaderMaterial).uniforms.uA.value.setRGB(...K_.a);
    this.group.add(s.stand === null ? s.floor : s.disc);
    if (s.stand === null) for (const m of s.orbits) this.group.add(m);
    if (kind === 2 && s.stand === null) {
      const r = (s.size / K) * 0.95;
      s.pillar.scale.set(r, 7, r);
      s.pillar.position.set(x, y + 3.5, z);
      this.group.add(s.pillar);
    }
    this.live.push(s);
  }

  /**
   * The guide arrows: from (x, z) toward (tx, tz), or null to put them away. Call every frame while they show
   * (they follow you).
   */
  arrows(from: { x: number; z: number } | null, to: { x: number; z: number } | null): void {
    if (!from || !to) {
      this.arrowOn = 0;
      this.arrowAt = null;
      return;
    }
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d < 1) {
      this.arrowOn = 0;
      this.arrowAt = null;
      return;
    }
    if (this.arrowOn === 0) this.arrowT = 0;
    this.arrowOn = 1;
    // 7 Dec 2026 (the owner: "The arrow glyph stays in one direction and place through out not moving while the
    // operator is moving"): laid once where you stood, pointing the way, and left there; laid again only when you've
    // gone 9 m from that spot or the way has turned more than ~35°.
    const a = this.arrowAt;
    const fx0 = dx / d;
    const fz0 = dz / d;
    if (a && Math.hypot(from.x - a.x, from.z - a.z) < 9 && fx0 * a.fx + fz0 * a.fz > 0.82) return;
    this.arrowAt = { x: from.x, z: from.z, fx: fx0, fz: fz0 };
    if (a) this.arrowT = 0;
    this.fwd.set(fx0, 0, fz0);
    // Lay the strip on the ground: 2 m ahead, 10 m long (or to the target), 1.9 m wide.
    const len = Math.min(10, Math.max(2, d - 2));
    const pos = this.arrowMesh.geometry.attributes.position as BufferAttribute;
    const fx = this.fwd.x;
    const fz = this.fwd.z;
    for (let i = 0; i < pos.count; i++) {
      // PlaneGeometry(1,1,16,1): x in [-0.5, 0.5] (along), y in [-0.5, 0.5] (across).
      const u = (i % 17) / 16;
      const v = i < 17 ? 0.5 : -0.5;
      const along = 2 + u * len;
      const px = from.x + fx * along - fz * v * 1.9;
      const pz = from.z + fz * along + fx * v * 1.9;
      pos.setXYZ(i, px, this.groundAt(px, pz) + 0.12, pz);
    }
    pos.needsUpdate = true;
  }

  /** Every frame. */
  update(dt: number): void {
    this.time += dt;
    if (this.warm > 0 && --this.warm === 0) {
      const w = this.slots[0];
      if (!this.live.includes(w)) for (const m of [w.floor, w.disc, w.pillar, ...w.orbits]) m.removeFromParent();
    }
    const t = this.time;
    // One flicker shared by every glyph, stepped 24 times a second like a real arc.
    const q = Math.floor(t * 24);
    this.flicker = 0.75 + 0.5 * (((((Math.sin(q * 12.9898) * 43758.5453) % 1) + 1) % 1));
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i];
      const age = t - s.at - s.delay;
      const life = s.life - s.delay;
      if (age >= life || (s.follow && !s.follow(_at))) {
        this.retire(s);
        continue;
      }
      // the power-down sound as it starts to close
      if (s.last < life - FADE && age >= life - FADE) this.onClose?.(s.kind, s.x, s.y, s.z);
      // the slowed clock the reveal runs on
      const ta = age * SLOW;
      if (s.follow) {
        s.x = _at.x;
        s.y = _at.y;
        s.z = _at.z;
        s.stand = _at.yaw;
        s.disc.position.set(_at.x, _at.y, _at.z);
        s.disc.rotation.set(0, _at.yaw, 0);
      }
      s.disc.visible = age > 0;
      const fade = ease((life - age) / FADE) * ease(age / 0.9 + 0.15);
      const fu = (s.floor.material as ShaderMaterial).uniforms;
      fu.uT.value = ta;
      fu.uFl.value = this.flicker;
      fu.uFade.value = fade;
      s.orbits.forEach((o, k) => {
        const u = (o.material as ShaderMaterial).uniforms;
        u.uT.value = s.kind === 4 ? ta + 1 : ta;
        u.uFl.value = this.flicker;
        u.uFade.value = fade;
        const r = (s.size / K) * (0.45 + k * 0.1);
        o.scale.set(r * 2.2, r * 2.2, 1);
        o.position.set(s.x, s.y + 1.05, s.z);
        o.rotation.set(Math.PI / 2 + Math.sin(age * (0.4 + k * 0.13) + k * 2) * (0.5 + k * 0.25), age * (0.25 + k * 0.1) * (k % 2 ? -1 : 1), k * 1.1);
      });
      if (s.pillar.parent) {
        const u = (s.pillar.material as ShaderMaterial).uniforms;
        u.uT.value = ta;
        u.uFade.value = fade;
      }
      if (age > 0) this.emitFor(s, ta, dt, life * SLOW);
      s.last = age;
    }
    this.stepSparks(dt);
    // The arrows fade in and out.
    const af = this.arrowMat.uniforms.uFade;
    af.value += (this.arrowOn - af.value) * Math.min(1, dt * 4);
    this.arrowT += dt;
    this.arrowMat.uniforms.uT.value = this.arrowT;
    this.arrowMesh.visible = af.value > 0.01;
  }

  dispose(): void {
    for (const s of this.slots) {
      (s.floor.material as ShaderMaterial).dispose();
      s.floor.geometry.dispose();
      for (const o of s.orbits) (o.material as ShaderMaterial).dispose();
      (s.pillar.material as ShaderMaterial).dispose();
      s.pillar.geometry.dispose();
    }
    this.slots[0]?.disc.geometry.dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as ShaderMaterial).dispose();
    this.arrowMesh.geometry.dispose();
    this.arrowMat.dispose();
    this.live.length = 0;
  }

  private retire(s: Slot): void {
    const i = this.live.indexOf(s);
    if (i >= 0) this.live.splice(i, 1);
    s.floor.removeFromParent();
    s.disc.removeFromParent();
    for (const o of s.orbits) o.removeFromParent();
    s.pillar.removeFromParent();
  }

  /** The sparks a glyph throws this frame: off the welding tip while it draws, crackle bursts from the rim after. */
  private emitFor(s: Slot, age: number, dt: number, life: number): void {
    const share = this.tier === 0 ? 0.35 : this.tier === 1 ? 0.7 : 1;
    const tint = KIND[s.kind].spark;
    const R = s.size / K;
    const prog = s.kind === 1 ? (age - 0.3) / 1.1 : s.kind === 2 ? (age - 0.5) / 1.6 : s.kind === 3 ? (age - 0.7) / 1.0 : (age - 0.08) / 0.25;
    const P = Math.min(1, Math.max(0, prog));
    if (s.stand !== null) {
      // A standing disc: a ring burst as it opens, then crackles off its rim, thrown forward.
      const c = Math.cos(s.stand);
      const sn = Math.sin(s.stand);
      const fwd = { x: sn, y: 0.1, z: c };
      const rim = (an: number) => ({ x: s.x + Math.cos(an) * R * c, y: s.y + Math.sin(an) * R, z: s.z - Math.cos(an) * R * sn });
      if (s.last * SLOW < 0.05 && age >= 0.05) for (let k = 0; k < 18; k++) { const p = rim((k / 18) * 6.283); this.emit(p.x, p.y, p.z, Math.ceil(3 * share), 2.2, 1, tint, s.y - 1.4, fwd); }
      if (age > 0.4 && Math.random() < dt * 6 * share) { const p = rim(Math.random() * 6.283); this.emit(p.x, p.y, p.z, 6 + ((Math.random() * 8) | 0), 1.8, 1.2, tint, s.y - 1.4, fwd); }
      return;
    }
    const y = s.y + 0.06;
    if ((s.kind === 1 || s.kind === 2) && P > 0 && P < 1) {
      const pr = s.kind === 1 ? P : Math.min(1, Math.max(0, P * 1.35 - 0.35));
      const an = (pr - 0.5) * Math.PI * 2 - age * (s.kind === 1 ? 0.35 : 0.12);
      this.emit(s.x + Math.cos(an) * R, y, s.z - Math.sin(an) * R, Math.ceil(dt * (s.kind === 1 ? 220 : 90) * share), 2.6, 1.8, tint, s.y);
    }
    if (s.kind === 3 && P > 0 && P < 1) {
      const an = Math.random() * 6.283;
      const rr = Math.min(1, P * 1.15) * R;
      this.emit(s.x + Math.cos(an) * rr, y, s.z + Math.sin(an) * rr, Math.ceil(dt * 160 * share), 2.2, 2.2, tint, s.y);
    }
    if (s.kind === 4 && s.last * SLOW < 0.12 && age >= 0.12)
      for (let k = 0; k < 24; k++) {
        const an = (k / 24) * 6.283;
        this.emit(s.x + Math.cos(an) * 0.4, y, s.z + Math.sin(an) * 0.4, Math.ceil(6 * share), 4, 2.5, tint, s.y, { x: Math.cos(an), y: 0.2, z: Math.sin(an) });
      }
    if (P >= 0.6 && age < life - FADE * SLOW && Math.random() < dt * (s.kind === 4 ? 9 : s.kind === 2 ? 2 : 5) * share) {
      const an = Math.random() * 6.283;
      const rr = (Math.random() < 0.6 ? 1 : 0.7) * R;
      this.emit(s.x + Math.cos(an) * rr, y, s.z + Math.sin(an) * rr, 8 + ((Math.random() * 10) | 0), 2.4, 1.6, tint, s.y);
    }
  }

  /** A burst of sparks where something struck (a bullet on the shield). */
  burst(x: number, y: number, z: number, kind: GlyphKind = 1): void {
    this.onBurst?.(x, y, z);
    this.emit(x, y, z, this.tier === 0 ? 8 : 16, 3, 1.5, KIND[kind].spark, y - 1.5);
  }

  private emit(x: number, y: number, z: number, n: number, speed: number, up: number, tint: [number, number, number], floor: number, dir?: { x: number; y: number; z: number }): void {
    for (let i = 0; i < n; i++) {
      const s = this.sp[this.spI++ % this.sp.length];
      s.p.set(x, y, z);
      s.v.set((Math.random() - 0.5) * 2, Math.random() * 0.6, (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      if (dir) {
        s.v.x += dir.x * speed * 0.8;
        s.v.y += dir.y * speed * 0.8;
        s.v.z += dir.z * speed * 0.8;
      }
      s.v.y += up * Math.random();
      s.life = s.max = 0.25 + Math.random() * 0.55;
      s.floor = floor + 0.03;
      s.tint = tint;
    }
  }

  private stepSparks(dt: number): void {
    let any = false;
    const P = this.spPos;
    const C = this.spCol;
    for (let i = 0; i < this.sp.length; i++) {
      const s = this.sp[i];
      const o = i * 6;
      if (s.life <= 0) {
        C.fill(0, o, o + 6);
        P.fill(0, o, o + 6);
        continue;
      }
      any = true;
      s.life -= dt;
      s.v.y -= 9.8 * dt;
      s.v.multiplyScalar(1 - 1.5 * dt);
      s.p.addScaledVector(s.v, dt);
      if (s.p.y < s.floor) {
        s.p.y = s.floor;
        s.v.y *= -0.3;
        s.v.x *= 0.5;
        s.v.z *= 0.5;
      }
      const k = Math.max(0, s.life / s.max);
      const L = 0.035;
      P[o] = s.p.x;
      P[o + 1] = s.p.y;
      P[o + 2] = s.p.z;
      P[o + 3] = s.p.x - s.v.x * L;
      P[o + 4] = s.p.y - s.v.y * L;
      P[o + 5] = s.p.z - s.v.z * L;
      const hot = k * k * 2.2;
      const [r, g, b] = s.tint;
      C[o] = Math.min(2, hot + r * k);
      C[o + 1] = Math.min(2, hot * 0.95 + g * k);
      C[o + 2] = Math.min(2, hot * 0.8 + b * k);
      C[o + 3] = r * k * 0.5;
      C[o + 4] = g * k * 0.5;
      C[o + 5] = b * k * 0.5;
    }
    this.sparkMesh.visible = any;
    if (any) {
      this.spHead.needsUpdate = true;
      this.spColBuf.needsUpdate = true;
    }
  }
}
