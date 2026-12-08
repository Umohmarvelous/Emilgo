// Dev only: a line-up of people, for screenshots. Not in any build.
//   /dev/humans.html?tier=1&set=outfits|hair|tiers|face|poses&pose=hair&cam=front|back|face
// Players are the scanned people; &gen=1 shows the generated ones instead (the fallback).
import { KITS } from "../src/world/human/gear";
import { KIT_BY_ID, wornFrom } from "../src/shop/kit";
import { ACESFilmicToneMapping, AmbientLight, Matrix4, Vector3, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer } from "three";
import { Human, loadOperators, loadScans, type Tier } from "../src/world/human";
import { newHold } from "../src/world/human/hold";
import { realGunGeometry, realGunMaterial } from "../src/world/gunModels";
import { setClipSet } from "../src/world/human/mocapPose";
import { nativeOpTemplate } from "../src/world/human/op";
import { skinMaskDebug, warriorStyle } from "../src/world/human/warriorNative";
import { COLOURWAYS, SKIN_TONES } from "../src/world/human/colourways";
import { loadScanLevel } from "../src/world/human/scanbody";
import { FREE_OUTFITS, HAIRS, HOODIE_COLORS, OUTFITS, cleanLook, uniformLook, type Look } from "../src/world/human/wardrobe";

const q = new URLSearchParams(location.search);
if (!q.get("gen")) {
  await loadScans();
  await Promise.all([loadScanLevel(2), loadScanLevel(3), loadOperators()]);
}
if (q.get("uvdebug")) (globalThis as { __uvDebug?: boolean }).__uvDebug = true;
const tier = Number(q.get("tier") ?? 1) as Tier;
const set = q.get("set") ?? "outfits";
const cam = q.get("cam") ?? "front";
/** set=warrior: speed, stance, air, the gun (kind, mode 0 low / 1 aim / 2 across the chest), a label. */
const WARRIOR: [number, number, number, string, number, string][] = [
  [0, 0, 0, "", 0, "idle"], [1.6, 0, 0, "", 0, "walk"], [5, 0, 0, "", 0, "run"], [8.5, 0, 0, "", 0, "sprint"],
  [0, 1, 0, "", 0, "crouch"], [3, 0, 1, "", 0, "jump"], [0, 0, 0, "rifle", 1, "aim"], [4, 0, 0, "rifle", 0, "run low"],
  [8.5, 0, 0, "rifle", 2, "sprint gun"], [0, 0, 0, "pistol", 1, "pistol"],
];
const wOnly = Number(q.get("only") ?? -1);
// &style=0..3: the African Warrior's colour styles (warriorNative.ts WARRIOR_STYLES), for the owner to pick from
if (q.get("style")) warriorStyle.value = Number(q.get("style"));
if (q.get("skinmask")) skinMaskDebug.value = 1;
const r = new WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true });
r.setPixelRatio(Math.min(2, devicePixelRatio));
r.setSize(innerWidth, innerHeight);
r.outputColorSpace = SRGBColorSpace;
r.toneMapping = ACESFilmicToneMapping;
r.toneMappingExposure = 1.05;
const scene = new Scene();
scene.background = new Color(q.get("bg") ? Number(`0x${q.get("bg")}`) : 0x6f7f8f);
// (&bg=rrggbb &nofloor=1: a portrait, E4)
scene.add(new HemisphereLight(0xdfefff, 0x6a5040, 1.2));
const key = new DirectionalLight(0xfff0dd, 2.4);
key.position.set(3, 5, 6);
scene.add(key);
const rim = new DirectionalLight(0xbfd8ff, 1.6);
rim.position.set(-4, 3, -5);
scene.add(rim);
scene.add(new AmbientLight(0xffffff, 0.15));
const floor = new Mesh(new PlaneGeometry(40, 40), new MeshStandardMaterial({ color: 0x8a8378, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
if (!q.get("nofloor")) scene.add(floor);

const looks: Look[] = [];
const base = (o: Partial<Look>) => cleanLook({ body: "m", skin: 4, hair: "lowcut", hairColor: 0, outfit: "street", extras: [], height: 1, ...o });
if (set === "outfits") {
  for (const o of OUTFITS) looks.push(base({ outfit: o.id, body: o.fits ?? (looks.length % 2 ? "f" : "m"), skin: looks.length % 8, hair: o.fits === "f" ? "afro" : "lowcut" }));
} else if (set === "hair") {
  HAIRS.forEach((h, i) => looks.push(base({ hair: h.id, body: i % 2 ? "f" : "m", skin: (i * 3) % 8, outfit: FREE_OUTFITS[i % FREE_OUTFITS.length].id, extras: i === 2 ? ["earrings"] : i === 4 ? ["glasses"] : i === 6 ? ["headset"] : [] })));
  looks.push(base({ body: "f", extras: ["gele", "earrings"], outfit: "patch_dress", skin: 2 }));
  looks.push(base({ body: "m", extras: ["fila", "shades", "watch"], outfit: "outfit_ankara", skin: 6 }));
} else if (set === "tiers") {
  for (const t of [0, 1, 2]) looks.push(base({ body: "f", hair: "afro", outfit: "patch_dress", skin: 3 }));
} else if (set === "move") {
  for (let i = 0; i < 7; i++) looks.push(base({ body: i % 2 ? "f" : "m", hair: i % 2 ? "braids" : "lowcut", outfit: ["street", "cami_jeans", "hero", "sweater", "beach", "office", "outfit_ankara"][i], skin: i }));
} else if (set === "afro") {
  looks.push(base({ body: "f", hair: "afro", outfit: "patch_dress", skin: 3 }));
  looks.push(base({ body: "f", hair: "afro", outfit: "patch_dress", skin: 3 }));
} else if (set === "face") {
  looks.push(base({ body: "f", hair: "bun", outfit: "office", skin: 3, extras: ["earrings"] }));
  looks.push(base({ body: "m", hair: "lowcut", outfit: "sweater", skin: 5 }));
} else if (set === "uniform") {
  const hs = ["afro", "lowcut", "braids", "fade", "bun"] as const;
  for (let i = 0; i < 5; i++) looks.push(uniformLook(base({ body: i % 2 ? "f" : "m", hair: hs[i], skin: (i * 3) % 8 }), [7, 18, 3, 12, 20][i]));
} else if (set === "eight") {
  for (let i = 0; i < 8; i++) looks.push(base({ body: i % 3 === 1 ? "f" : "m", hair: (["lowcut", "afro", "braids", "fade"] as const)[i % 4], skin: (i * 3) % 8 }));
} else if (set === "suits") {
  // v6 2.13: the suit's colours and designs (with &gear=0: the operator's body), e.g. &colors=white,mustard&designs=plain,stripe.
  const cols = (q.get("colors") ?? "white,mustard,green,sky,crimson,rose").split(",");
  const des = (q.get("designs") ?? "plain,twotone,stripe,block,tracksuit,plates").split(",");
  cols.forEach((c, i) => looks.push(base({ body: "f", hoodie: Math.max(0, HOODIE_COLORS.findIndex((h) => h.id === c)), design: des[i % des.length] as never })));
} else if (set === "dances") {
  // v6 max (3.9): the seven motion-captured dances side by side (with &gear=0), each on a loop.
  for (let i = 0; i < 7; i++) looks.push(base({ body: "m", hoodie: [5, 7, 14, 17, 18, 11, 6][i] }));
} else if (set === "pack") {
  // v7 (2.11): the backpack's straps from four sides (with &gear=0): back, three-quarter, side, front; m and f.
  // &only=0..3: one of the four, close up.
  for (let i = 0; i < (q.get("only") ? 1 : 4); i++) looks.push(base({ body: q.get("body") === "f" ? "f" : "m", hoodie: 5 }));
} else if (set === "mythic") {
  // v9: the mythic operator (with &gear=0): stages 1, 2, 3, 3 in the four cores, or &stage=&core= for all four.
  const black = HOODIE_COLORS.findIndex((c) => c.id === "black");
  for (let i = 0; i < 4; i++) looks.push(base({ body: "f", hoodie: black, myth: Number(q.get("stage") ?? [1, 2, 3, 3][i]), core: Number(q.get("core") ?? i) }));
} else if (set === "warrior") {
  // 7 Dec 2026: the African Warrior on his own rig (&gear=0 &hold=rifle): idle, walk, run, sprint, crouch, jump, aim,
  // low ready, sprint with the gun, pistol. &only=k: just that one.
  // &styles=1: the four colour styles side by side, standing (for the owner's pick).
  const n = q.get("styles") ? 4 : q.get("tones") ? SKIN_TONES.length : q.get("ways") ? COLOURWAYS.length : q.get("only") ? 1 : WARRIOR.length;
  for (let i = 0; i < n; i++) looks.push(base({ body: q.get("body") === "f" ? "f" : "m" }));
} else if (set === "poses") {
  for (const p of ["relaxed", "hip", "hair", "hero", "arms"]) looks.push(base({ body: p === "hero" || p === "arms" ? "m" : "f", hair: "afro", outfit: p === "hero" ? "hero" : "patch_dress", skin: 3 }));
}
// &n=1: only the first one(s), centred
if (q.get("n")) looks.length = Math.min(looks.length, Number(q.get("n")));
const people: Human[] = [];
/** set=warrior: each held gun's model, placed where the hold put it every frame. */
const guns: [Human, Mesh][] = [];
const gap = set === "face" ? 0.5 : set === "warrior" ? (q.get("ways") ? 0.75 : 1.0) : 0.85;
(window as unknown as { __people: Human[] }).__people = people;
(window as unknown as { __native: typeof nativeOpTemplate }).__native = nativeOpTemplate;
looks.forEach((l, i) => {
  const t = set === "tiers" ? (i as Tier) : tier;
  const h = new Human(l, t, { featured: true, seed: i });
  h.mesh.position.x = (i - (looks.length - 1) / 2) * gap;
  if (cam === "back") h.mesh.rotation.y = Math.PI;
  if (q.get("rot")) h.mesh.rotation.y = Number(q.get("rot"));
  if (set === "afro" && i === 1) h.mesh.rotation.y = Math.PI / 2;
  if (cam === "side" || (set === "move" && q.get("cam") !== "front")) h.mesh.rotation.y = Math.PI / 2;
  if (set === "poses") h.setPose((["relaxed", "hip", "hair", "hero", "arms"] as const)[i]);
  if (q.get("pose")) h.setPose(q.get("pose") as never);
  const DANCE_IDS = ["charleston", "twist", "salsa", "lambada", "kazachok", "breaking", "ballet"] as const;
  const em = set === "dances" ? DANCE_IDS[i % DANCE_IDS.length] : q.get("emote");
  if (em) {
    h.emote(em as never);
    // Again whenever it ends (a dance's clip arrives a moment after the bodies).
    setInterval(() => {
      if (!h.anim.emote) h.emote(em as never);
    }, 100);
  }
  if (q.get("nonormal")) ((h.mesh.material as unknown) as { normalMap: unknown }).normalMap = null;
  // v4: the operator's gear (?gear=ladder: tiers 0–4 across; ?gear=0..4 for all; ?kit=0..2).
  const gq = q.get("gear");
  if (gq !== null) h.setGear(KITS[Number(q.get("kit") ?? i) % KITS.length], gq === "ladder" ? i % 5 : Number(gq));
  // v4 rework: a gun in the hands (?hold=pistol|rifle|smg|shotgun&mode=0 low|1 aim|2 sprint&pitch=r); ?torch=1.
  const hq = q.get("hold");
  if (hq) {
    const hd = newHold(hq as never);
    hd.mode = Number(q.get("mode") ?? 1) as 0 | 1 | 2;
    hd.pitch = Number(q.get("pitch") ?? 0);
    h.hold = hd;
  }
  if (set === "warrior" && q.get("styles")) setTimeout(() => ((h.mesh.material as { userData: { style?: number } }).userData.style = i), 0);
  // &tones=1: every skin tone; &ways=1: every colourway (colourways.ts), standing, on the chosen body.
  const lineup = q.get("tones") || q.get("ways");
  if (set === "warrior" && lineup) h.setKit(wornFrom(q.get("tones") ? `.....${SKIN_TONES[i].id}` : `...${COLOURWAYS[i].id}..${q.get("tone") ?? ""}`));
  if (set === "warrior" && !q.get("styles") && !lineup) {
    // &way=<colourway id>&tone=<tone id>: one look on every pose
    // (&hair=feathers: his headdress)
    // (&char=soldier|viking: a bought character)
    if (q.get("way") || q.get("tone") || q.get("hair") || q.get("char")) h.setKit(wornFrom(`${q.get("hair") ?? ""}...${q.get("way") ?? ""}..${q.get("tone") ?? ""}.${q.get("char") ?? ""}`));
    const w = WARRIOR[wOnly >= 0 ? wOnly : i];
    if (w[3]) {
      const hd = newHold(w[3] as never);
      hd.mode = w[4] as 0 | 1 | 2;
      hd.pitch = Number(q.get("pitch") ?? 0);
      h.hold = hd;
      if (q.get("stow")) h.hold = null;
      const g = new Mesh(realGunGeometry(w[3] as never, 3), realGunMaterial(3));
      g.matrixAutoUpdate = false;
      scene.add(g);
      guns.push([h, g]);
    }
  }
  if (q.get("torch")) h.torch = true;
  // v9: the katana drawn (0 … 1).
  if (q.get("draw")) h.katanaDraw = Number(q.get("draw"));
  if (set === "pack" || q.get("pack")) h.wearPack(true);
  // &shared=1: the shared clips (no body's own clip set)
  if (q.get("shared")) setClipSet(h.anim, null);
  if (set === "pack") h.mesh.rotation.y = [Math.PI, Math.PI * 0.75, Math.PI / 2, 0.35][Number(q.get("only") ?? i)];
  // v6 max: the tactical sprint's pose (?tac=1, with &speed=10.5).
  if (q.get("tac")) h.anim.tacWant = 1;
  // v6 max: the suit's effects (?camo=1; ?power=1 strength | 2 speed).
  // v6 max (3.5): swimming (?swim=1, with &speed=2.8&cam=side).
  if (q.get("swim")) h.anim.swimWant = 1;
  // v6 max (3.8): the figurines (set=figs).
  if (set === "figs") h.setFigurine(FIGURINES[i % FIGURINES.length]);
  // v6 max (3.7): growth (?fierce=1..3, or ladder: 0–3 across).
  const fq2 = q.get("fierce");
  if (fq2) h.setFierce(fq2 === "ladder" ? i % 4 : Number(fq2));
  // v6 max: an action over and over (?action=powerup).
  if (q.get("action")) {
    h.act(q.get("action") as never);
    setInterval(() => h.act(q.get("action") as never), 2200);
  }
  if (q.get("camo") || q.get("power")) {
    const pk = Number(q.get("power") ?? 0);
    const col = pk === 1 ? [1, 0.35, 0.05] : [0.35, 0.8, 1];
    setInterval(() => h.setFx(Number(q.get("camo") ?? 0), pk, col[0], col[1], col[2], pk ? 1 : 0, performance.now() / 1000), 16);
  }
  // v4: zombies (?zombie=all: the eight kinds across; ?zombie=<kind>; &blood=1).
  const zq = q.get("zombie");
  if (zq !== null) {
    const kinds = ["shambler", "runner", "crawler", "bloater", "screamer", "brute", "lurker", "masked"];
    h.setZombie(zq === "all" ? kinds[i % kinds.length] : zq, q.get("blood") === "1");
    if (q.get("still") !== "1") h.anim.undead = true;
  }
  // &wear=hair.face.back.skin.flair (shop/kit.ts wire form), or &wear=all: each one item across; &mann=1 the mannequin
  const kq = q.get("wear");
  if (kq !== null || q.get("mann")) {
    const all = ["afro", "cornrows", "nubian", "headwrap", "locs", "tribal_mask", "pharaoh_mask", "iron_spear", "war_axe", "war_shield", "shotel"];
    const ways = ["", "night", "jade", "ash", "royal"];
    const w = kq === "all" ? (() => { const id = all[(i + Number(q.get("from") ?? 0)) % all.length]; const it = KIT_BY_ID[id]; return wornFrom([it.slot === "hair" ? id : "", it.slot === "face" ? id : "", it.slot === "back" ? id : "", ways[i % ways.length]].join(".")); })() : wornFrom(kq ?? "");
    h.setKit(w, q.get("mann") === "1");
  }
  scene.add(h.mesh);
  people.push(h);
});
const w = (looks.length - 1) * gap + 1;
const camera = new PerspectiveCamera(set === "face" ? 20 : 35, innerWidth / innerHeight, 0.05, 100);
if (set === "face" || set === "afro" || cam === "face") {
  // (&fy=1.5&fd=0.6: a closer look at another height, e.g. the operator's face.)
  const fy = Number(q.get("fy") ?? 1.58);
  camera.position.set(0, fy + 0.02, Number(q.get("fd") ?? 1.6));
  camera.lookAt(0, fy, 0);
} else if (set === "pack") {
  camera.fov = 24;
  camera.position.set(0, 1.3, Number(q.get("dist") ?? 3.3));
  camera.lookAt(0, 1.28, 0);
} else if (q.get("zoom") === "hand") {
  camera.fov = 22;
  camera.position.set(0.9, 0.95, 1.1);
  camera.lookAt(0.2, 0.8, 0);
} else if (q.get("zoom") === "feet") {
  camera.fov = 25;
  camera.position.set(0.6, 0.35, 1.3);
  camera.lookAt(0, 0.12, 0);
} else {
  const d = Math.max(3.2, (w / 2) / Math.tan((35 * Math.PI) / 360) / (innerWidth / innerHeight) + 1.2);
  camera.position.set(0, 1.05, d);
  camera.lookAt(0, 0.9, 0);
}
const speed = Number(q.get("speed") ?? 0);
const stance = Number(q.get("stance") ?? 0);
let last = performance.now();
let tris = 0;
for (const p of people) tris += p.triangles;
console.log("TRIS", people.map((p) => p.triangles).join(","), "total", tris);
(window as any).__ready = false;
let frames = 0;
function tick(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (set === "move") {
    // walk, run, sprint, crouch, crouch-walk, prone crawl, caught
    const sp = [2, 6, 9, 0, 1.4, 0.5, 0];
    const st = [0, 0, 0, 1, 1, 2, 0];
    people.forEach((p, i) => {
      if (i === 6 && p.anim.dead < 0 && now > 1500) p.kill(0.6);
      p.update(dt, sp[i], st[i]);
    });
  } else if (set === "warrior") {
    people.forEach((p, i) => {
      const w = WARRIOR[q.get("styles") || q.get("tones") || q.get("ways") ? 0 : wOnly >= 0 ? wOnly : i];
      // &grade=0.4: running up a slope (< 0 down it), v11 row 11
      if (q.get("grade")) p.grade = Number(q.get("grade"));
      p.update(dt, w[0], w[1], w[2]);
    });
  } else for (const p of people) p.update(dt, speed, stance);
  // &team=2f8cff: the team's colour marks (v11 B19); &cap=1 with the captain's band too
  if (q.get("team")) for (const p of people) { p.setTeam(parseInt(q.get("team")!, 16)); if (q.get("cap")) p.setCaptain(true); }
  for (const [h, g] of guns) {
    if (h.hold?.ready) g.matrix.multiplyMatrices(h.mesh.matrixWorld, h.hold.local);
    else if (q.get("stow")) {
      // &stow=1: the gun slung on the back as gunsView.ts places it (its stowOf, copied: the chest bone's frame).
      const R = h.restJoints;
      const backZ = R.chest.z - 0.17;
      const bottom = new Vector3(R.upperArmR.x * 0.7, R.hips.y + 0.04, backZ - 0.02);
      const top = new Vector3(R.upperArmL.x * 0.55, R.neck.y + 0.06, backZ);
      const z = top.sub(bottom).normalize();
      const y = new Vector3().crossVectors(z, new Vector3(0, 0, -1)).normalize();
      const x = new Vector3().crossVectors(y, z).normalize();
      const back = new Matrix4().makeBasis(x, y, z).setPosition(bottom.x - R.chest.x, bottom.y - R.chest.y, bottom.z - R.chest.z);
      g.matrix.copy(h.mesh.matrixWorld).multiply(h.boneMeshMatrix("chest", new Matrix4())).multiply(back);
    }
  }
  r.render(scene, camera);
  if (++frames > 20) (window as any).__ready = true;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
(window as any).__info = { calls: () => r.info.render.calls, tris: () => r.info.render.triangles };
if (q.get("tex")) {
  // Show the first person's painted texture over the scene.
  import("../src/world/human/paint").then(({ paintLook }) => {
    const c = paintLook(looks[Number(q.get("tex")) || 0], tier, 512);
    c.style.cssText = "position:fixed;left:0;top:0;width:600px;height:600px;image-rendering:pixelated;outline:1px solid #fff";
    document.body.append(c);
  });
}
// Winding check: a face whose normal disagrees with its vertices' normals is inside-out.
{
  let bad = 0;
  let all = 0;
  for (const h of people) {
    const g = h.mesh.geometry;
    const P = g.attributes.position.array as Float32Array;
    const N = g.attributes.normal.array as Float32Array;
    const I = g.index!.array;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const nx = N[a] + N[b] + N[c], ny = N[a + 1] + N[b + 1] + N[c + 1], nz = N[a + 2] + N[b + 2] + N[c + 2];
      const d = fx * nx + fy * ny + fz * nz;
      if (Math.hypot(fx, fy, fz) < 1e-12) continue;
      all++;
      if (d < 0) bad++;
    }
  }
  console.log("WINDING bad", bad, "of", all);
}

// Dev: the first person's normal map as a PNG data URL (window.__nm()).
(window as unknown as { __nm: () => string }).__nm = () => {
  const t = (people[0].mesh.material as unknown as { normalMap: { image: { data: Uint8Array; width: number; height: number } } }).normalMap;
  const { data, width, height } = t.image;
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const g = c.getContext("2d")!;
  const img = g.createImageData(width, height);
  for (let y = 0; y < height; y++) img.data.set(data.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
  g.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
};
