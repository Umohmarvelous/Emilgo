// v10 (row 5): the big world's edge, drawn as dust instead of a wall. Four tall curtains on the world's bounds, in
// one draw: the haze's own colour, drifting bands of blown sand, thickening toward the ground and as you come near;
// close up (inside the restricted band) Concept 4's white cracks flicker across it. Behind it the land fades out,
// so the far mountains and the world's end are never seen. No texture; one draw; nothing allocated per frame.

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, type Vector3 } from "three";

const HEIGHT = 90;

const VERT = /* glsl */ `
attribute vec2 aUv;
varying vec2 vUv;
varying vec3 vW;
void main(){ vUv=aUv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

const FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vW;
uniform float uT, uNear, uBand; uniform vec3 uCol, uCam;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p*=2.03;a*=.5;}return s;}
void main(){
  // u along the edge (metres), v up (metres)
  float u=vUv.x, v=vUv.y;
  vec2 q=vec2(u*.035+uT*.09, v*.05-uT*.02);
  float n=fbm(q)*.7+fbm(q*3.1+vec2(uT*.3,0.))*.3;
  // thick at the ground, thinning upward; bands of blown sand
  float body=smoothstep(${HEIGHT.toFixed(1)},0.,v)*(.55+.45*n);
  float bands=smoothstep(.55,.85,fbm(vec2(u*.02-uT*.25, v*.12)))*.35;
  float a=clamp(body+bands*smoothstep(40.,0.,v),0.,1.);
  // nearer, denser (a far edge is mostly haze anyway)
  float d=length(vW.xz-uCam.xz);
  a*=mix(.55,1.,smoothstep(220.,30.,d));
  vec3 c=uCol*(.92+.16*n);
  // inside the band: the Shatter's white cracks flicker across the dust near you
  if(uNear>0.){
    vec2 g=vec2(u,v)*.18; vec2 i=floor(g), f=fract(g);
    float cr=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(float(x),float(y)); vec2 r=o+vec2(h2(i+o),h2(i+o+7.))-f; cr=max(cr,1.-smoothstep(0.,.06,abs(length(r)-.5)));}
    float flick=step(.4,h2(vec2(floor(uT*12.),3.)));
    float close=smoothstep(60.,0.,d)*smoothstep(30.,0.,v);
    c+=vec3(.95,.97,1.)*cr*close*uNear*(.6+.8*flick);
    a=max(a,cr*close*uNear*.8);
  }
  gl_FragColor=vec4(c,a);
}`;

export class EdgeVeil {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private t = 0;

  /** The world's bounds (x0, z0, x1, z1). */
  constructor(b: { x0: number; z0: number; x1: number; z1: number }) {
    const { x0, z0, x1, z1 } = b;
    // Four quads, each from the ground to HEIGHT; aUv = (metres along, metres up).
    const sides: [number, number, number, number][] = [
      [x0, z0, x1, z0],
      [x1, z0, x1, z1],
      [x1, z1, x0, z1],
      [x0, z1, x0, z0],
    ];
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let along = 0;
    sides.forEach(([ax, az, bx, bz], k) => {
      const len = Math.hypot(bx - ax, bz - az);
      pos.push(ax, -20, az, bx, -20, bz, bx, HEIGHT, bz, ax, HEIGHT, az);
      uv.push(along, 0, along + len, 0, along + len, HEIGHT, along, HEIGHT);
      const o = k * 4;
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      along += len;
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("aUv", new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uT: { value: 0 }, uNear: { value: 0 }, uBand: { value: 0 }, uCol: { value: new Color(0.8, 0.68, 0.52) }, uCam: { value: { x: 0, y: 0, z: 0 } } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** `haze`: the sky's haze colour now; `near`: 0 … 1, how deep into the restricted band you are. */
  update(dt: number, cam: Vector3, haze: Color | null, near: number): void {
    this.t += dt;
    const u = this.mat.uniforms;
    u.uT.value = this.t;
    u.uCam.value = cam;
    u.uNear.value += (near - u.uNear.value) * Math.min(1, dt * 3);
    if (haze) (u.uCol.value as Color).copy(haze);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
