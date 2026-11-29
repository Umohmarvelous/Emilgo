// LOOTLINE v10: the glyph theatre. One three.js scene; every glyph is drawn by a shader (no textures),
// the way it will be in the game: a ground quad, spark streaks, orbit rings, a few instanced shards, a pillar.
{
const canvas = document.getElementById("theatre");
const R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
R.setPixelRatio(Math.min(2, devicePixelRatio || 1));
R.setClearColor(0x07080b);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x07080b, 0.06);
const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 200);

const NOISE = `
#define PI 3.14159265
float h1(float n){return fract(sin(n)*43758.5453);}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p*=2.03;a*=.5;}return s;}
vec2 rot(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
float vor(vec2 x){vec2 n=floor(x),f=fract(x);float a=8.,b=8.;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j));vec2 o=vec2(h2(n+g),h2(n+g+17.));vec2 r=g+o-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}return sqrt(b)-sqrt(a);}
`;

// ── The ground: dark sand; Concept 4 drains its colour and cracks it ───────────────────────────────
const groundMat = new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uMode: { value: 1 }, uFl: { value: 1 }, uLit: { value: new THREE.Color(1, 0.7, 0.3) } },
  vertexShader: `varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: NOISE + `
  varying vec2 vP; uniform float uT,uMode,uFl; uniform vec3 uLit;
  void main(){
    float r=length(vP);
    float n=fbm(vP*1.3)*.6+fbm(vP*7.)*.4;
    vec3 sand=mix(vec3(.16,.11,.07),vec3(.32,.22,.13),n);
    // the glyph's light on the ground
    float lit=(exp(-r*r*.2)+.6*exp(-r*r*1.4))*smoothstep(0.,.6,uT)*uFl;
    vec3 c=sand*(.32+3.2*lit*uLit);
    if(uMode>3.5&&uMode<4.5){
      float drain=smoothstep(3.2,2.2,r)*smoothstep(0.,.15,uT);
      float g=dot(c,vec3(.3,.59,.11)); c=mix(c,vec3(g*.8,g*.85,g),drain);
      float crack=smoothstep(.05,0.,vor(vP*1.6+3.))*smoothstep(3.,1.,r)*smoothstep(.05,.3,uT);
      c+=crack*vec3(.9,.92,1.)*(1.4+sin(uT*9.)*.2)*uFl;
    }
    if(uMode>2.5&&uMode<3.5){
      float crack=smoothstep(.07,0.,vor(vP*2.2))*smoothstep(2.6,.4,r)*smoothstep(.0,.7,uT);
      c+=crack*mix(vec3(1.,.25,.02),vec3(1.,.7,.2),smoothstep(.6,1.6,uT))*(1.4+.4*sin(uT*3.+r*4.));
    }
    if(uMode>1.5&&uMode<2.5){ // a sun waking underground
      float bleed=smoothstep(.09,0.,vor(vP*3.))*smoothstep(2.4,0.,r)*smoothstep(0.,.5,uT)*smoothstep(1.6,.8,uT);
      c+=bleed*vec3(.4,.9,1.)*2.;
    }
    gl_FragColor=vec4(c,1.);
  }`,
});
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), groundMat);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// ── The glyph itself (rings, ticks, a band of Nsibidi-style strokes, two stars, the core) ─────────
const GLYPH = NOISE + `
varying vec2 vUv; uniform float uT,uMode,uKind,uFl; uniform vec3 uA,uB;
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
  float br=(fbm(vec2(q.x*9.+3.,tq*13.+k))-.5)*amp*1.4*smoothstep(.45,1.,x); // a fork near the rim
  float d=min(abs(q.y-off),abs(q.y-off-br)+.002);
  float m=on*step(.4,q.x)*step(q.x,.98)*pow(1.-fract(ph),1.5);
  return vec2(smoothstep(.011,.002,d),exp(-d*45.))*m;
}
float sweep(vec2 p,float prog,float dir,float off){float a=fract((atan(p.y,p.x)/(2.*PI)+.5)*dir+off);return smoothstep(prog,prog-.015,a);}
float tip(vec2 p,float prog,float dir,float off){float a=fract((atan(p.y,p.x)/(2.*PI)+.5)*dir+off);return exp(-abs(a-prog)*60.)*step(prog,.999);}
void main(){
  vec2 p=(vUv-.5)*2.4; float r=length(p), t=uT; float tq=floor(t*24.)/24.;
  float M=uMode;
  // draw-on: Concept 1 burns round, 2 spirals, 3 rises from the centre outward, 4 is there at once
  float prog=M<1.5?clamp((t-.3)/1.1,0.,1.):M<2.5?clamp((t-.5)/1.6,0.,1.):M<3.5?clamp((t-.7)/1.,0.,1.):clamp((t-.08)/.25,0.,1.);
  float spin=M<1.5?.35:M<2.5?.12:M<3.5?.05:.25+2.5*exp(-t*1.4);
  vec2 p1=rot(p,t*spin), p2=rot(p,-t*spin*1.5), p3=rot(p,t*spin*.6);
  float L=0., T=0.; float w=M>2.5&&M<3.5?.022:.011;
  // rings
  float rings=ln(r-1.,w*1.3)+ln(r-.955,w*.6)+ln(r-.70,w)+ln(r-.655,w*.6)+ln(r-.40,w*.8)+ln(r-.12,w*.8);
  // ticks round the rim
  float ta=fract((atan(p1.y,p1.x)/(2.*PI)+.5)*96.);
  float ticks=ln(ta-.5,.09)*step(.965,r)*step(r,.995);
  // the outer band of strokes
  float N=30., ang=(atan(p2.y,p2.x)/(2.*PI)+.5)*N, id=floor(ang);
  vec2 q=vec2((fract(ang)*2.-1.)*1.3,(r-.83)/.085);
  float band=ln(rune(q,id+uKind*31.),.13)*step(abs(q.y),1.1)*step(.4,h1(id*9.1+uKind)+.3);
  // inner band
  float N2=16., ang2=(atan(p3.y,p3.x)/(2.*PI)+.5)*N2, id2=floor(ang2);
  vec2 q2=vec2((fract(ang2)*2.-1.)*1.2,(r-.53)/.08);
  float band2=ln(rune(q2,id2*1.3+50.+uKind*17.),.14)*step(abs(q2.y),1.1);
  // two squares (an eight-point star) and a hexagram
  float star=ln(ngon(p1,4.,.66),w)+ln(ngon(rot(p1,PI*.25),4.,.66),w);
  float hexa=ln(ngon(p2,3.,.4),w)+ln(ngon(rot(p2,PI),3.,.4),w);
  float spokes=ln(fract((atan(p3.y,p3.x)/(2.*PI)+.5)*12.)-.5,.03/max(r,.05))*step(.12,r)*step(r,.4);
  if(M>1.5&&M<2.5){ // Celestial: constellations, not runes
    vec2 g=p2*9.; float s=0.; vec2 i=floor(g);
    for(int k=0;k<1;k++){ vec2 o=vec2(h2(i),h2(i+3.)); s=max(s,smoothstep(.12,0.,length(fract(g)-o))*step(.6,h2(i+9.))); }
    band=max(band*.5,s*step(.72,r)*step(r,.94));
  }
  // the draw-on per element (alternate directions, offsets), the hot tip
  float pr=prog;
  if(M>1.5&&M<2.5) pr=clamp(prog*1.35-r*.35,0.,1.); // spiral: the inside first
  if(M>2.5&&M<3.5) pr=smoothstep(r-.1,r+.05,prog*1.15)>0.?1.:0.; // rises from the centre
  L+=rings*sweep(p1,pr,1.,0.);
  L+=ticks*sweep(p1,pr,-1.,.25);
  L+=band*sweep(p2,pr,1.,.5);
  L+=band2*sweep(p3,pr,-1.,.1);
  L+=star*sweep(p1,pr,1.,.75);
  L+=hexa*sweep(p2,pr,-1.,.6);
  L+=spokes*sweep(p3,pr,1.,.3);
  T=(rings+band)*tip(p1,pr,1.,0.)*(M<1.5?1.:.4);
  L=min(L,1.4);
  // bloom round every drawn line (no post pass: the glow is in the shader)
  float G=(gw(r-1.,w*1.3)+gw(r-.70,w)+gw(r-.40,w*.8)+gw(r-.12,w))*sweep(p1,pr,1.,0.)
         +.6*(gw(ngon(p1,4.,.66),w)+gw(ngon(rot(p1,PI*.25),4.,.66),w))*sweep(p1,pr,1.,.75)
         +.5*(gw(ngon(p2,3.,.4),w)+gw(ngon(rot(p2,PI),3.,.4),w))*sweep(p2,pr,-1.,.6);
  // the electricity: arcs crawl along the outer and middle rings, bolts leap across once it is drawn
  float big=M>3.5?2.:M>2.5&&M<3.5?1.4:M>1.5&&M<2.5?.6:1.;
  vec2 dir=p/max(r,1e-3);
  float sect=smoothstep(.48,.7,vn(dir*2.2+vec2(tq*3.1,7.)));
  vec2 e1=arcR(p,1.,.05*big,1.,tq)*sect, e2=arcR(p,.70,.04*big,4.,tq)*(1.-sect)*step(.45,vn(dir*3.+tq*2.));
  vec2 e3=arcR(p,.40,.03*big,9.,tq)*step(.55,vn(dir*2.+tq*4.+3.));
  vec2 E=(e1+e2*.9+e3*.7)*sweep(p1,pr,1.,0.);
  float drawn=smoothstep(.55,1.,prog);
  vec2 B=(bolt(p,0.,t,tq,.2*big)+bolt(p,1.,t,tq,.2*big)+(M>3.5?bolt(p,2.,t,tq,.3)+bolt(p,3.,t,tq,.3):vec2(0)))*drawn*(M>1.5&&M<2.5?.5:1.);
  E+=B;
  // flicker / burn (1), heartbeat (2), cooling magma (3), blinding (4)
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
  // the white-hot flare at the drawing tip (1 and 2): the welding point the sparks fly from
  if(M<2.5&&prog>0.&&prog<1.){
    float prr=M<1.5?prog:clamp(prog*1.35-.35,0.,1.);
    float an=(prr-.5)*2.*PI-t*spin; vec2 tp=vec2(cos(an),sin(an));
    float dd=length(p-tp);
    c+=white*(exp(-dd*dd*900.)*5.+exp(-dd*14.)*.5)*(.8+.4*uFl)+cA*exp(-dd*5.)*.35;
  }
  // the soft halo round it all, the ignition spark and the shockwave
  float halo=exp(-pow((r-.8)*2.6,2.))*.22*smoothstep(0.,1.,prog);
  c+=col*halo;
  float spark=exp(-r*r*120.)*exp(-pow(t-.12,2.)*60.)*(M<3.5?6.:2.);
  float wave=exp(-pow((r-t*(M>3.5?2.2:1.6))*14.,2.))*exp(-t*2.)*(M>3.5?3.:1.2);
  c+=vec3(1.,.85,.5)*spark+(M>3.5?vec3(.55,.35,1.):cA)*wave;
  float a=smoothstep(1.18,1.06,r);
  gl_FragColor=vec4(c*a,1.);
}`;
const mkGlyph = (size) =>
  new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uMode: { value: 1 }, uKind: { value: 0 }, uFl: { value: 1 }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: GLYPH,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
const floorGlyph = mkGlyph(5.2);
floorGlyph.rotation.x = -Math.PI / 2;
floorGlyph.position.y = 0.02;
scene.add(floorGlyph);
const wallGlyph = mkGlyph(1.7); // the shield disc and the portal ring stand up
scene.add(wallGlyph);

// ── Guide arrows: a trail of glyph chevrons on the ground, a pulse running along them ──────────────
const arrowMat = new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uA: { value: new THREE.Color(1, 0.72, 0.25) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: NOISE + `varying vec2 vUv; uniform float uT; uniform vec3 uA;
  float ln(float d,float w){return smoothstep(w,w*.25,abs(d));}
  void main(){
    vec2 p=vec2(vUv.x*7.,(vUv.y-.5)*2.); float k=floor(p.x); vec2 q=vec2(fract(p.x)-.5,p.y);
    float chev=ln(abs(q.y)*.55+q.x-.05,.035)*step(abs(q.y),.8);
    float ring=ln(length(q)-.42,.02)+ln(length(q)-.36,.01);
    float a=atan(q.y,q.x); float tk=ln(fract(a/6.2831*24.)-.5,.12)*step(.44,length(q))*step(length(q),.48);
    float on=smoothstep(0.,.3,uT-k*.18);
    float pulse=exp(-pow(fract(uT*.45)*8.-k,2.)*1.5);
    float L=(chev*1.2+ring*.7+tk*.6)*on;
    vec3 c=mix(uA,vec3(1.,.97,.9),L*.5)*L*(.7+1.6*pulse);
    gl_FragColor=vec4(c,1.);
  }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});
const arrows = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.9), arrowMat);
arrows.rotation.x = -Math.PI / 2;
arrows.rotation.z = Math.PI / 2 + 0.35;
arrows.position.set(-2.3, 0.03, -5.4);
scene.add(arrows);

// ── Sparks: short white-hot streaks thrown off the drawing tip and the arcs, falling and bouncing (no rain) ──
const SPN = 260;
const spPos = new Float32Array(SPN * 6), spCol = new Float32Array(SPN * 6);
// each spark is a camera-facing streak quad (instanced), thick enough to read on a phone
const spg = new THREE.InstancedBufferGeometry();
spg.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
spg.setIndex([0, 1, 2, 0, 2, 3]);
spg.setAttribute("aHead", new THREE.InterleavedBufferAttribute(new THREE.InstancedInterleavedBuffer(spPos, 6), 3, 0));
spg.setAttribute("aTail", new THREE.InterleavedBufferAttribute(spg.attributes.aHead.data, 3, 3));
spg.setAttribute("aCH", new THREE.InterleavedBufferAttribute(new THREE.InstancedInterleavedBuffer(spCol, 6), 3, 0));
spg.setAttribute("aCT", new THREE.InterleavedBufferAttribute(spg.attributes.aCH.data, 3, 3));
spg.instanceCount = SPN;
const sparks = new THREE.Mesh(spg, new THREE.ShaderMaterial({
  vertexShader: `attribute vec3 aHead,aTail,aCH,aCT; varying vec3 vC; varying float vY;
  void main(){
    vec3 P=mix(aTail,aHead,position.x);
    vec3 d=aHead-aTail; vec3 v=normalize(cameraPosition-P);
    vec3 s=cross(d,v); float l=length(s); s=l>1e-6?s/l:vec3(0.,1.,0.);
    P+=s*position.y*mix(.006,.013,position.x);
    vC=mix(aCT,aCH,position.x); vY=position.y;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }`,
  fragmentShader: `varying vec3 vC; varying float vY; void main(){ gl_FragColor=vec4(vC*(1.-vY*vY)*1.4,1.); }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
}));
sparks.frustumCulled = false;
scene.add(sparks);
const SP = [...Array(SPN)].map(() => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1 }));
let spI = 0, spTint = [1, 0.75, 0.35];
function emit(x, y, z, n, speed, up, dir) {
  for (let i = 0; i < n; i++) {
    const s = SP[spI++ % SPN];
    s.p.set(x, y, z);
    s.v.set((Math.random() - 0.5) * 2, Math.random() * 0.6, (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.4 + Math.random()));
    if (dir) s.v.addScaledVector(dir, speed * 0.8);
    s.v.y += up * Math.random();
    s.life = s.max = 0.25 + Math.random() * 0.55;
  }
}
function sparkStep(dt) {
  for (let i = 0; i < SPN; i++) {
    const s = SP[i], o = i * 6;
    if (s.life <= 0) { spCol.fill(0, o, o + 6); continue; }
    s.life -= dt;
    s.v.y -= 9.8 * dt; s.v.multiplyScalar(1 - 1.5 * dt);
    s.p.addScaledVector(s.v, dt);
    if (s.p.y < 0.02) { s.p.y = 0.02; s.v.y *= -0.3; s.v.x *= 0.5; s.v.z *= 0.5; }
    const k = Math.max(0, s.life / s.max), L = 0.035;
    spPos[o] = s.p.x; spPos[o + 1] = s.p.y; spPos[o + 2] = s.p.z;
    spPos[o + 3] = s.p.x - s.v.x * L; spPos[o + 4] = s.p.y - s.v.y * L; spPos[o + 5] = s.p.z - s.v.z * L;
    const hot = k * k * 2.2; // the head is white-hot, the tail the glyph's colour, both cool as they die
    spCol[o] = Math.min(2, hot + spTint[0] * k); spCol[o + 1] = Math.min(2, hot * 0.95 + spTint[1] * k); spCol[o + 2] = Math.min(2, hot * 0.8 + spTint[2] * k);
    spCol[o + 3] = spTint[0] * k * 0.5; spCol[o + 4] = spTint[1] * k * 0.5; spCol[o + 5] = spTint[2] * k * 0.5;
  }
  spg.attributes.aHead.data.needsUpdate = true; spg.attributes.aCH.data.needsUpdate = true;
}
const resetSparks = () => { for (const s of SP) s.life = 0; };

// ── Orbit rings (after Eternals' golden linework): three thin rings with light nodes, turning like a gyroscope ──
const orbMat = new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uFl: { value: 1 }, uA: { value: new THREE.Color(1, 0.72, 0.3) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec2 vUv; uniform float uT,uFl; uniform vec3 uA;
  void main(){
    vec2 p=(vUv-.5)*2.2; float r=length(p); float a=fract(atan(p.y,p.x)/6.2831853+.5);
    float prog=clamp((uT-1.1)/1.1,0.,1.); float on=smoothstep(prog,prog-.02,a);
    float d=abs(r-.95), d2=abs(r-.9);
    float line=smoothstep(.007,.0015,d)+exp(-d*80.)*.45;
    float dash=smoothstep(.004,.001,d2)*step(.55,fract(a*64.));
    float f=fract(a*6.)-.5; vec2 q=vec2(f*r*1.047,r-.95); float node=exp(-dot(q,q)*5000.)*3.+exp(-length(q)*40.)*.5;
    vec3 c=(uA*(line+dash*.6)+vec3(1.,.96,.85)*node)*on*(1.3+.4*uFl);
    gl_FragColor=vec4(c*smoothstep(1.06,1.,r),1.);
  }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
const orbits = [0, 1, 2].map((i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6 + i * 0.5, 2.6 + i * 0.5), orbMat); scene.add(m); return m; });

// ── Shards of light (1, 3, 4) and the pillar (2) ─────────────────────────────────────────────────
const SN = 22;
const shardMat = new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
const shards = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.11), shardMat, SN);
const sh = [...Array(SN)].map(() => ({ a: Math.random() * 6.28, r: 0.7 + Math.random() * 1.6, y: 0.1 + Math.random() * 0.9, s: 0.6 + Math.random() }));
scene.add(shards);
const pillar = new THREE.Mesh(
  new THREE.CylinderGeometry(2.45, 2.45, 7, 64, 1, true),
  new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 vUv; uniform float uT; void main(){
      float rise=smoothstep(0.,1.,(uT-1.7)*1.2); float y=vUv.y;
      float a=(1.-y)*step(y,rise)*.35*(.75+.25*sin(uT*2.6));
      float fil=0.; for(int k=0;k<3;k++){ float x=fract(vUv.x*3.+float(k)*.13+.05*sin(y*22.+uT*7.+float(k)*2.)+uT*.04)-.5; fil+=exp(-x*x*2500.); }
      gl_FragColor=vec4((vec3(.45,.9,1.)*a+vec3(.8,.97,1.)*fil*a*2.)*1.3,1.); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }),
);
pillar.position.y = 3.5;
scene.add(pillar);

// ── A stand-in operator (the game uses the real one) ──────────────────────────────────────────────
const body = new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.55, metalness: 0.35 });
const op = new THREE.Group();
const add = (geo) => { const m = new THREE.Mesh(geo, body); op.add(m); return m; };
const UP = new THREE.Vector3(0, 1, 0), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
// a limb between two joints (a unit cylinder stretched and turned)
const bone = (r0, r1) => { const m = add(new THREE.CylinderGeometry(r1, r0, 1, 10)); m.userData.r = r0; return m; };
function span(m, a, b) {
  _a.fromArray(a); _b.fromArray(b); _d.subVectors(_b, _a);
  const len = _d.length();
  m.position.addVectors(_a, _b).multiplyScalar(0.5);
  m.scale.set(1, len, 1);
  m.quaternion.setFromUnitVectors(UP, _d.normalize());
}
const torso = add(new THREE.CylinderGeometry(0.19, 0.15, 0.6, 14)); torso.position.y = 1.2;
const hips = add(new THREE.SphereGeometry(0.16, 14, 10)); hips.position.y = 0.92; hips.scale.set(1.1, 0.7, 0.8);
const head = add(new THREE.SphereGeometry(0.12, 16, 12));
const hood = add(new THREE.ConeGeometry(0.15, 0.22, 14)); 
const parts = { uaR: bone(0.065, 0.055), faR: bone(0.055, 0.045), uaL: bone(0.065, 0.055), faL: bone(0.055, 0.045), thL: bone(0.09, 0.075), shL: bone(0.07, 0.055), thR: bone(0.09, 0.075), shR: bone(0.07, 0.055) };
const fists = [add(new THREE.SphereGeometry(0.055, 10, 8)), add(new THREE.SphereGeometry(0.055, 10, 8))];
scene.add(op);
const light = new THREE.PointLight(0xffb050, 0, 16, 2);
light.position.set(0, 0.6, 0);
scene.add(light);
scene.add(new THREE.HemisphereLight(0x556677, 0x110a05, 0.5));
// joints (operator space, facing +z). REST; the gesture (hands circling before the chest); BLOCK = the owner's picture:
// right forearm across the forehead, fist by the left temple, elbow out and up; left arm low, bent, hand by the hip;
// mid-step, weight back, head ducked into the arm.
const REST = { sR: [0.23, 1.47, 0], eR: [0.27, 1.17, -0.02], hR: [0.28, 0.9, 0.04], sL: [-0.23, 1.47, 0], eL: [-0.27, 1.17, -0.02], hL: [-0.28, 0.9, 0.04],
  hipR: [0.1, 0.92, 0], kR: [0.11, 0.5, 0.02], fR: [0.11, 0.06, -0.02], hipL: [-0.1, 0.92, 0], kL: [-0.11, 0.5, 0.02], fL: [-0.11, 0.06, -0.02], head: [0, 1.66, 0.01] };
const BLOCK = { sR: [0.23, 1.47, 0], eR: [0.44, 1.66, 0.16], hR: [-0.06, 1.72, 0.2], sL: [-0.23, 1.45, 0], eL: [-0.33, 1.2, 0.02], hL: [-0.16, 1.02, 0.2],
  hipR: [0.1, 0.9, 0], kR: [0.16, 0.5, -0.1], fR: [0.2, 0.06, -0.3], hipL: [-0.1, 0.9, 0], kL: [-0.12, 0.49, 0.2], fL: [-0.14, 0.06, 0.26], head: [0.03, 1.61, 0.06] };
const mix = (A, B, k) => { const o = {}; for (const j in A) o[j] = A[j].map((v, i) => v + (B[j][i] - v) * k); return o; };
function pose(mode, t) {
  let J = REST;
  if (mode === "shield") {
    if (t < 0.4) { // the gesture: both hands circle in front of the chest, opposite ways
      const w = t * 18, g = Math.min(1, t / 0.1);
      const G = { ...REST, eR: [0.3, 1.25, 0.18], hR: [0.1 + 0.08 * Math.cos(w), 1.32 + 0.08 * Math.sin(w), 0.34], eL: [-0.3, 1.25, 0.18], hL: [-0.1 - 0.08 * Math.cos(-w), 1.32 + 0.08 * Math.sin(-w), 0.34] };
      J = mix(REST, G, g);
    } else J = mix(REST, BLOCK, Math.min(1, (t - 0.4) / 0.14));
  }
  span(parts.uaR, J.sR, J.eR); span(parts.faR, J.eR, J.hR); span(parts.uaL, J.sL, J.eL); span(parts.faL, J.eL, J.hL);
  span(parts.thR, J.hipR, J.kR); span(parts.shR, J.kR, J.fR); span(parts.thL, J.hipL, J.kL); span(parts.shL, J.kL, J.fL);
  fists[0].position.fromArray(J.hR); fists[1].position.fromArray(J.hL);
  head.position.fromArray(J.head); hood.position.set(J.head[0], J.head[1] + 0.05, J.head[2] - 0.03);
}

// ── The modes ──────────────────────────────────────────────────────────────────────────────────
const MODES = {
  mandala: { m: 1, a: [1.0, 0.62, 0.16], b: [1.0, 0.82, 0.35], light: 0xffa040, title: "Concept 1 · The Sorcerer's Mandala", use: "Shield, guide arrows and every general glyph. Burns itself round like a welding arc: a white-hot point draws it, sparks spit off and bounce, electricity crawls the rings, golden orbit rings turn round you." },
  celestial: { m: 2, a: [0.35, 0.92, 1.0], b: [1.0, 0.8, 0.35], light: 0x60d8ff, title: "Concept 2 · The Celestial Awakening", use: "Treasure reveal and the portal. Light bleeds up through the cracks, a cyan-and-gold spiral of constellations draws in, it beats like a heart, a pillar of light with living filaments rises round you." },
  ancestral: { m: 3, a: [1.0, 0.7, 0.18], b: [0.95, 0.45, 0.1], light: 0xff5a10, title: "Concept 3 · The Ancestral War-Circle", use: "The mythic operator and the drop-in. A drum-boom, magma seeps up through the cracks, thick patterns rise from the centre and cool to gold; heavy arcs crack across it." },
  shatter: { m: 4, a: [0.92, 0.94, 1.0], b: [0.7, 0.55, 1.0], light: 0xb0a0ff, title: "Concept 4 · The Reality Shatter", use: "The world's edge and the MVP finish. Colour drains, the ground cracks white, the circle spins violently, a purple shockwave and a burst of sparks, lightning forks across the circle." },
  shield: { m: 1, a: [1.0, 0.62, 0.16], b: [1.0, 0.82, 0.35], light: 0xffa040, title: "The shield (Mandala, standing)", use: "Press the shield: a quick two-hand Strange gesture, then your block pose: forearm across the forehead, the other arm low. The disc stops bullets from the front for 3 s. Each pickup adds one to the counter." },
  arrows: { m: 1, a: [1.0, 0.62, 0.16], b: [1.0, 0.82, 0.35], light: 0xffa040, title: "Guide arrows", use: "Glyph chevrons burn into the ground one after another and a pulse runs along them: where the treasure is, the way back from the edge, the next objective." },
  portal: { m: 2, a: [0.35, 0.92, 1.0], b: [1.0, 0.8, 0.35], light: 0x60d8ff, title: "The portal item (Celestial, standing)", use: "Use the item, pick a region on the map, a ring opens in front of you showing that place; step through." },
};
let mode = "mandala", t0 = performance.now(), lastT = 0, lastT0 = 0;
const cap = document.getElementById("cap");
function setMode(k) {
  mode = k; t0 = performance.now();
  const M = MODES[k];
  for (const g of [floorGlyph, wallGlyph]) {
    g.material.uniforms.uMode.value = M.m;
    g.material.uniforms.uA.value.setRGB(...M.a);
    g.material.uniforms.uB.value.setRGB(...M.b);
  }
  groundMat.uniforms.uMode.value = M.m;
  groundMat.uniforms.uLit.value.setRGB(...M.a);
  light.color.set(M.light);
  spTint = M.m === 4 ? [0.8, 0.75, 1] : M.m === 2 ? [0.55, 0.9, 1] : M.m === 3 ? [1, 0.45, 0.12] : [1, 0.7, 0.3];
  orbMat.uniforms.uA.value.setRGB(...M.a);
  resetSparks(); lastT = 0; lastT0 = 0;
  shardMat.color.set(M.m === 4 ? 0xd8d0ff : M.m === 3 ? 0xffa030 : 0xffc060);
  cap.querySelector("b").textContent = M.title;
  cap.querySelector("span").textContent = M.use;
  document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === k));
}
document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
document.getElementById("replay").addEventListener("click", () => { t0 = performance.now(); resetSparks(); lastT = 0; lastT0 = 0; });

const dummy = new THREE.Object3D();
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
function size() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * R.getPixelRatio()) || canvas.height !== Math.round(h * R.getPixelRatio())) {
    R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  }
}
function frame(now) {
  size();
  const t = (now - t0) / 1000;
  const M = MODES[mode];
  const stand = mode === "shield" || mode === "portal";
  const dt = Math.min(0.05, Math.max(0, t - lastT)); lastT = t;
  // one flicker shared by the glyph, the ground and the light, stepped 24 times a second like a real arc
  const q = Math.floor(t * 24), fl = 0.75 + 0.5 * (Math.sin(q * 12.9898) * 43758.5453 % 1 + 1) % 1;
  for (const u of [floorGlyph.material.uniforms, wallGlyph.material.uniforms]) { u.uT.value = t; u.uFl.value = fl; }
  groundMat.uniforms.uT.value = t; groundMat.uniforms.uFl.value = fl; orbMat.uniforms.uT.value = t; orbMat.uniforms.uFl.value = fl; arrowMat.uniforms.uT.value = t; pillar.material.uniforms.uT.value = t;
  floorGlyph.visible = !stand && mode !== "arrows";
  wallGlyph.visible = stand;
  arrows.visible = mode === "arrows";
  pillar.visible = mode === "celestial";
  shards.visible = M.m !== 2 && !stand && mode !== "arrows";
  floorGlyph.position.y = 0.02 + (M.m === 1 ? 0.03 * Math.min(1, Math.max(0, t - 1.5)) : 0);
  // the block pose: the gesture first (0–0.35 s), then the pose; the disc a step in front of the raised forearm
  pose(mode, t);
  op.position.set(0, 0, 0);
  op.rotation.y = 0;
  wallGlyph.position.set(mode === "shield" ? -0.12 : 0, mode === "shield" ? 1.45 : 1.25, mode === "shield" ? 0.75 : 1.4);
  wallGlyph.scale.setScalar(mode === "portal" ? 1.6 : 0.68);
  wallGlyph.rotation.set(0, 0, 0);
  wallGlyph.material.uniforms.uT.value = mode === "shield" ? Math.max(0, t - 0.4) : t;
  op.visible = true;
  // shards levitate and turn (counter-clockwise), reality-shatter floats up and down
  for (let i = 0; i < SN; i++) {
    const s = sh[i];
    const a = s.a - t * 0.25 * s.s;
    const y = M.m === 4 ? 0.3 + 0.6 * (0.5 + 0.5 * Math.sin(t * 1.3 + i)) : s.y * Math.min(1, Math.max(0, (t - 1.2) / 1.5));
    dummy.position.set(Math.cos(a) * s.r, y, Math.sin(a) * s.r);
    dummy.rotation.set(t * s.s, t * 0.7 * s.s, i);
    dummy.scale.setScalar(Math.min(1, Math.max(0, t - 1)) * s.s);
    dummy.updateMatrix();
    shards.setMatrixAt(i, dummy.matrix);
  }
  shards.instanceMatrix.needsUpdate = true;
  // Eternals-style orbit rings round the operator (the floor concepts)
  const orbOn = !stand && mode !== "arrows";
  orbits.forEach((o, i) => {
    o.visible = orbOn;
    o.position.set(0, 1.05, 0);
    o.rotation.set(Math.PI / 2 + Math.sin(t * (0.4 + i * 0.13) + i * 2) * (0.5 + i * 0.25), t * (0.25 + i * 0.1) * (i % 2 ? -1 : 1), i * 1.1);
  });
  orbMat.uniforms.uT.value = M.m === 4 ? t + 1 : t;
  // sparks: from the welding tip while it draws, then crackle bursts from the rim
  const SC = 5.2 / 2.4;
  const prog = M.m === 1 ? (t - 0.3) / 1.1 : M.m === 2 ? (t - 0.5) / 1.6 : M.m === 3 ? (t - 0.7) / 1.0 : (t - 0.08) / 0.25;
  if (!stand && mode !== "arrows") {
    const P = Math.min(1, Math.max(0, prog));
    if ((M.m === 1 || M.m === 2) && P > 0 && P < 1) {
      const pr = M.m === 1 ? P : Math.min(1, Math.max(0, P * 1.35 - 0.35));
      const an = (pr - 0.5) * Math.PI * 2 - t * (M.m === 1 ? 0.35 : 0.12);
      emit(Math.cos(an) * SC, 0.05, -Math.sin(an) * SC, Math.ceil(dt * (M.m === 1 ? 220 : 90)), 2.6, 1.8);
    }
    if (M.m === 3 && P > 0 && P < 1) { const an = Math.random() * 6.283, rr = Math.min(1, P * 1.15) * SC; emit(Math.cos(an) * rr, 0.05, Math.sin(an) * rr, Math.ceil(dt * 160), 2.2, 2.2); }
    if (M.m === 4 && lastT0 < 0.12 && t >= 0.12) for (let k = 0; k < 24; k++) { const an = k / 24 * 6.283; emit(Math.cos(an) * 0.4, 0.1, Math.sin(an) * 0.4, 6, 4, 2.5, new THREE.Vector3(Math.cos(an), 0.2, Math.sin(an))); }
    if (P >= 0.6 && Math.random() < dt * (M.m === 4 ? 9 : M.m === 2 ? 2 : 5)) { const an = Math.random() * 6.283, rr = (Math.random() < 0.6 ? 1 : 0.7) * SC; emit(Math.cos(an) * rr, 0.05, Math.sin(an) * rr, 8 + (Math.random() * 10 | 0), 2.4, 1.6); }
  } else if (stand) {
    const ts = mode === "shield" ? t - 0.4 : t, wp = wallGlyph.position, rad = (1.7 / 2.4) * wallGlyph.scale.x;
    const fwd = new THREE.Vector3(0, 0.1, 1);
    if (lastT0 < (mode === "shield" ? 0.4 : 0.3) && t >= (mode === "shield" ? 0.4 : 0.3)) for (let k = 0; k < 18; k++) { const an = k / 18 * 6.283; emit(wp.x + Math.cos(an) * rad, wp.y + Math.sin(an) * rad, wp.z, 3, 2.2, 1, fwd); }
    if (ts > 0.5 && Math.random() < dt * 6) { const an = Math.random() * 6.283; emit(wp.x + Math.cos(an) * rad, wp.y + Math.sin(an) * rad, wp.z + 0.02, 6 + (Math.random() * 8 | 0), 1.8, 1.2, fwd); }
  }
  lastT0 = t;
  sparkStep(dt);
  light.intensity = (stand ? 3.6 : 6.5 * Math.min(1, t * 1.5) * (M.m === 2 ? 0.8 + 0.4 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.6), 10) : 1)) * fl;
  light.position.set(wallGlyph.visible ? wallGlyph.position.x : 0, wallGlyph.visible ? 1.3 : 0.5, wallGlyph.visible ? wallGlyph.position.z : 0);
  // the camera: a push-in from the boots, then a slow orbit (a shake on Concept 4's shockwave)
  const push = Math.min(1, t / 2.5), e = 1 - Math.pow(1 - push, 3);
  const orb = (still || mode === "shield" ? 0 : t * 0.12) + (mode === "shield" ? 0.92 : stand ? 0.25 : 0.6);
  const dist = mode === "arrows" ? 9 : mode === "shield" ? 3.9 : stand ? 4.2 : 6.6 - 1.4 * e;
  const shake = M.m === 4 && !stand ? Math.max(0, 0.6 - t) * 0.12 : 0;
  if (mode === "arrows") { cam.position.set(2.6, 3.3, 3.4); cam.lookAt(-1.4, 0.2, -4.5); R.render(scene, cam); requestAnimationFrame(frame); return; }
  cam.position.set(Math.sin(orb) * dist + (Math.random() - 0.5) * shake, (mode === "arrows" ? 5.5 : stand ? 1.7 : 2.4 + 1.3 * e) + (Math.random() - 0.5) * shake, Math.cos(orb) * dist);
  cam.lookAt(mode === "arrows" ? 0.8 : 0, stand ? 1.25 : 0.6, mode === "arrows" ? -2.5 : 0);
  R.render(scene, cam);
  requestAnimationFrame(frame);
}
setMode("mandala");
requestAnimationFrame(frame);
}
