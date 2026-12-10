// Dev only: the game's icon (v5, 3.9; the owner: "the face of the character
// with the mask, the nose and eyes and some portions round them still visible
// like cod ... a sharp sword in a diagonal position ... the name of the game").
// The face is the game's own operator in the open-face mask, rendered here;
// the sword and the name are drawn over it. Needs `npm run dev` on :5173.
//
//   node dev/icon.mjs        → public/icons/icon-{1024,512,192,180}.png (with the name), icon-32.png and icon-bare-512.png (without)
//
// The name: SILO ZONE (the owner, 9 Nov 2026; Blackmask before it).

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = process.env.OUT ?? join(process.cwd(), "public/icons");
mkdirSync(OUT, { recursive: true });

// 10 Dec 2026 (the owner: "change a lot … not identical to the original image … maybe masking the shape to look like
// the African map … an action game icon"): the game's own African Warrior, rendered here head and shoulders under a hard
// warm rim light, inside the silhouette of Africa (Natural Earth's outline, public domain: tools/africa/africa.path),
// his head breaking out over its gold edge; embers behind, the name below.
const AFRICA = readFileSync("tools/africa/africa.path", "utf8").trim();
const COMPOSE = `(() => {
  const g = __game, st = g.stage, r = g.renderer, scene = st.scene;
  const me = st.me.mesh;
  const keep = new Set();
  for (let o = me; o; o = o.parent) keep.add(o);
  const hidden = [];
  const walk = (o) => { for (const ch of o.children) { if (ch === me || ch.isLight) continue; if (keep.has(ch)) walk(ch); else if (ch.visible) { ch.visible = false; hidden.push(ch); } } };
  walk(scene);
  const bg = scene.background; scene.background = null; const fog = scene.fog; scene.fog = null;
  r.setClearColor(0x000000, 1);
  const cam = st.camera;
  const S = 1024;
  r.setPixelRatio(1); r.setSize(S, S, false);
  // a low, three-quarter hero angle on his head and chest
  cam.aspect = 1; cam.fov = 30; cam.position.set(0.55, 1.28, 1.25); cam.lookAt(0.02, 1.42, 0); cam.updateProjectionMatrix();
  r.render(scene, cam);
  const shot = document.createElement('canvas'); shot.width = shot.height = S;
  shot.getContext('2d').drawImage(r.domElement, 0, 0, S, S);
  const sg = shot.getContext('2d'); const img = sg.getImageData(0, 0, S, S); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const l = Math.max(d[i], d[i+1], d[i+2]); if (l < 6) d[i+3] = 0; else if (l < 14) d[i+3] = Math.round(((l - 6) / 8) * 255); }
  sg.putImageData(img, 0, 0);
  // his head: where the head bone lands in the shot
  const hb = st.me.bones ? null : null;
  const hp = new cam.position.constructor(); (st.me.nativeRig ? st.me.nativeRig : st.me).bone?.('head')?.getWorldPosition?.(hp);
  if (hp.lengthSq() === 0) hp.set(0, 1.6, 0);
  hp.y += 0.1; hp.project(cam);
  const HX = (hp.x * 0.5 + 0.5) * S, HY = (-hp.y * 0.5 + 0.5) * S;
  const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  // the backdrop: night going to fire low down, embers
  const bgG = x.createLinearGradient(0, 0, 0, S); bgG.addColorStop(0, '#07080a'); bgG.addColorStop(0.55, '#1a0d06'); bgG.addColorStop(1, '#5a1c06');
  x.fillStyle = bgG; x.fillRect(0, 0, S, S);
  const glow = x.createRadialGradient(S * 0.5, S * 0.62, S * 0.05, S * 0.5, S * 0.6, S * 0.6); glow.addColorStop(0, 'rgba(255,140,40,.55)'); glow.addColorStop(1, 'rgba(255,90,20,0)');
  x.fillStyle = glow; x.fillRect(0, 0, S, S);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 140; k++) { const ex = rnd() * S, ey = S * 0.35 + rnd() * S * 0.65, er = 1 + rnd() * 3.5; x.fillStyle = 'rgba(255,' + Math.round(120 + rnd() * 100) + ',40,' + (0.25 + rnd() * 0.6).toFixed(2) + ')'; x.beginPath(); x.arc(ex, ey, er, 0, 6.283); x.fill(); }
  // Africa: fit into the square, a little low (room for the head above its north coast)
  const P = new Path2D(${JSON.stringify(AFRICA)});
  const minX = 120, maxX = 1490, minY = 95, maxY = 1500;
  const k = (S * 0.84) / (maxY - minY);
  const ox = S * 0.5 - ((minX + maxX) / 2) * k, oy = S * 0.15 - minY * k;
  const toS = (fn) => { x.save(); x.translate(ox, oy); x.scale(k, k); fn(); x.restore(); };
  // its fill: a sunset in the land, hot at the horizon
  toS(() => { x.save(); x.shadowColor = 'rgba(255,120,30,.9)'; x.shadowBlur = 60 / k; const lg = x.createLinearGradient(0, minY, 0, maxY); lg.addColorStop(0, '#2a1208'); lg.addColorStop(0.5, '#8a2c0a'); lg.addColorStop(0.8, '#e2661a'); lg.addColorStop(1, '#ffb347'); x.fillStyle = lg; x.fill(P); x.restore(); });
  // him inside it
  x.save(); toS(() => x.clip(P)); x.drawImage(shot, 0, S * 0.04); x.restore();
  // the gold edge: the continent's outline only (the country borders inside left out): the silhouette grown by a few
  // pixels, the silhouette itself cut out of it
  const mk = () => { const q = document.createElement('canvas'); q.width = q.height = S; return q; };
  const M = mk(); const mx = M.getContext('2d'); mx.translate(ox, oy); mx.scale(k, k); mx.fillStyle = '#fff'; mx.fill(P);
  const ring = (w, col) => { const E = mk(); const ex = E.getContext('2d'); for (let a = 0; a < 24; a++) ex.drawImage(M, Math.cos(a * 0.2618) * w, Math.sin(a * 0.2618) * w); ex.globalCompositeOperation = 'source-in'; ex.fillStyle = col; ex.fillRect(0, 0, S, S); ex.globalCompositeOperation = 'destination-out'; ex.drawImage(M, 0, 0); return E; };
  const gg = x.createLinearGradient(0, S * 0.1, 0, S * 0.95); gg.addColorStop(0, '#fff1b8'); gg.addColorStop(0.4, '#f2b538'); gg.addColorStop(1, '#a8650c');
  x.save(); x.shadowColor = 'rgba(255,150,40,.9)'; x.shadowBlur = S * 0.03; x.drawImage(ring(S * 0.012, '#000'), 0, 0); x.restore();
  const R = ring(S * 0.008, '#fff'); const rx2 = R.getContext('2d'); rx2.globalCompositeOperation = 'source-in'; rx2.fillStyle = gg; rx2.fillRect(0, 0, S, S); x.drawImage(R, 0, 0);
  // his head out over the edge (a soft round cut round it)
  x.save(); const hr = S * 0.13; const hg = x.createRadialGradient(HX, HY + S * 0.04, hr * 0.7, HX, HY + S * 0.04, hr); x.beginPath(); x.arc(HX, HY + S * 0.04, hr, 0, 6.283); x.clip();
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = S; const tx = tmp.getContext('2d'); tx.drawImage(shot, 0, S * 0.04); tx.globalCompositeOperation = 'destination-in'; const fm = tx.createRadialGradient(HX, HY + S * 0.04, hr * 0.72, HX, HY + S * 0.04, hr); fm.addColorStop(0, '#000'); fm.addColorStop(1, 'rgba(0,0,0,0)'); tx.fillStyle = fm; tx.fillRect(0, 0, S, S);
  x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = S * 0.02; x.drawImage(tmp, 0, 0); x.restore();
  // a corner frame
  x.strokeStyle = 'rgba(242,181,56,.9)'; x.lineWidth = S * 0.012; const m = S * 0.04, L = S * 0.12;
  for (const [cx, cy, sx, sy] of [[m, m, 1, 1], [S - m, m, -1, 1], [m, S - m, 1, -1], [S - m, S - m, -1, -1]]) { x.beginPath(); x.moveTo(cx, cy + sy * L); x.lineTo(cx, cy); x.lineTo(cx + sx * L, cy); x.stroke(); }
  const bare = document.createElement('canvas'); bare.width = bare.height = S; bare.getContext('2d').drawImage(c, 0, 0); window.__iconBare = bare;
  // the name, slanted like a strike
  const band = x.createLinearGradient(0, S * 0.72, 0, S); band.addColorStop(0, 'rgba(5,6,7,0)'); band.addColorStop(0.5, 'rgba(5,6,7,.8)'); band.addColorStop(1, 'rgba(5,6,7,.95)');
  x.fillStyle = band; x.fillRect(0, S * 0.72, S, S * 0.28);
  x.save(); x.translate(S * 0.5, S * 0.925); x.transform(1, 0, -0.18, 1, 0, 0);
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  x.font = '900 ' + Math.round(S * 0.135) + 'px Montserrat, "Arial Black", Impact, sans-serif';
  x.lineWidth = S * 0.016; x.strokeStyle = 'rgba(0,0,0,.9)'; x.strokeText('LOOTLINE', 0, 0);
  const tg = x.createLinearGradient(0, -S * 0.12, 0, 0); tg.addColorStop(0, '#ffffff'); tg.addColorStop(0.55, '#ffe08a'); tg.addColorStop(1, '#f29a1c');
  x.fillStyle = tg; x.fillText('LOOTLINE', 0, 0); x.restore();
  window.__icon = c;
  for (const o of hidden) o.visible = true; scene.background = bg; scene.fog = fog;
  return JSON.stringify({ HX: Math.round(HX), HY: Math.round(HY) });
})()`;

const size = (n, bare = false) => `(() => { const c = document.createElement('canvas'); c.width = c.height = ${n}; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(window.${bare ? "__iconBare" : "__icon"}, 0, 0, ${n}, ${n}); return c.toDataURL('image/png'); })()`;

const steps = [
  { until: "!!window.__game && !!document.querySelector('[data-screen=lobby]') && !!__game.stage.me", timeout: 120000 },
  { eval: "(()=>{const g=__game;g.settings.graphics='high';g.applySettings();document.querySelector('#ui').style.visibility='hidden';return 1})()", label: "tier" },
  { wait: 4000 },
  { eval: COMPOSE, label: "compose" },
  ...[1024, 512, 192, 180].map((n) => ({ saveEval: size(n), file: join(OUT, `icon-${n}.png`) })),
  { saveEval: size(32, true), file: join(OUT, "icon-32.png") },
  { saveEval: size(512, true), file: join(OUT, "icon-bare-512.png") },
];
const f = join(mkdtempSync(join(tmpdir(), "icon-")), "s.json");
writeFileSync(f, JSON.stringify(steps));
const out = execFileSync("node", ["dev/cdp.mjs", process.env.URL ?? "http://localhost:5173/", mkdtempSync(join(tmpdir(), "icon-out-")), f], { encoding: "utf8", env: { ...process.env, GPU: "1", VIEW: "600x600" }, timeout: 300000 });
console.log(out.split("\n").filter((l) => /compose|saved|failed|timeout|error|exception/i.test(l)).join("\n"));
