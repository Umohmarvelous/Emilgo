// Recorded sound effects (v4 rework R8; the brief: "sound effects from sources
// online for everything"). CC0 recordings from OpenGameArt: real gunshots at a
// range, a handgun's reload, cannon and firework bangs, park birds, a river,
// wind, a crowd. Each shot is cut at its first transient, trimmed, evened and
// faded; loops are cut to a length and cross-faded end to start. MP3 (mono) into
// assets-site/lib/sfx/ with a manifest the game reads (src/audio/samples.ts):
// a listed sample takes over its synthesised sound.
//
//   node tools/audio/sfx.mjs        (sources in tools/audio/in/sfx/, fetched if missing)

import { MPEGDecoder } from "mpg123-decoder";
import { OggVorbisDecoder } from "@wasm-audio-decoders/ogg-vorbis";
import { Mp3Encoder } from "@breezystack/lamejs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const IN = join(here, "in/sfx");
const OUT = join(here, "../../assets-site/lib/sfx");
mkdirSync(IN, { recursive: true });
mkdirSync(OUT, { recursive: true });

/** The sources: [local file, URL, page]. */
const SRC = {
  // v9 (the owner: "Gunshots should have a heavy cinematic crack and tail ... great-quality CC0 real-life assets"):
  // The Free Firearm Sound Library (Ben Jaszczak et al., "CC0 NO RIGHTS RESERVED"): real guns recorded at 96 kHz,
  // each near and at mid distance. 194 MB, unpacked into in/sfx/ffsl/.
  ffsl: ["ffsl.7z", "https://opengameart.org/sites/default/files/Prepared%20SFX%20Library.7z", "https://opengameart.org/content/the-free-firearm-sound-library (freefirearmsfx.com)"],
  // Kenney's Interface Sounds (CC0): the menus' taps; rubberduck's CC0 hits (bullets striking stone, metal, wood, earth).
  ui: ["kenney_interfaceSounds.zip", "https://opengameart.org/sites/default/files/kenney_interfaceSounds.zip", "https://opengameart.org/content/interface-sounds (Kenney, CC0)"],
  hits: ["sfx_breaking_and_falling.zip", "https://opengameart.org/sites/default/files/sfx_breaking_and_falling.zip", "https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx (rubberduck, CC0)"],
  woodMetal: ["100-CC0-wood-metal-SFX.zip", "https://opengameart.org/sites/default/files/100-CC0-wood-metal-SFX.zip", "https://opengameart.org/content/100-cc0-metal-and-wood-sfx (rubberduck, CC0)"],
  range: ["sounds.zip", "https://opengameart.org/sites/default/files/sounds.zip", "https://opengameart.org/content/gunshot-sounds"],
  bangs: ["25-CC0-bang-sfx.zip", "https://opengameart.org/sites/default/files/25-CC0-bang-sfx.zip", "https://opengameart.org/content/25-cc0-bang-firework-sfx"],
  reload: ["reload.wav", "https://opengameart.org/sites/default/files/reload.wav", "https://opengameart.org/content/handgun-reload-sound-effect"],
  arReload: ["assaultriflereload1_0.wav", "https://opengameart.org/sites/default/files/assaultriflereload1_0.wav", "https://opengameart.org/content/gun-reload-sounds"],
  pump: ["shotguncock_0.wav", "https://opengameart.org/sites/default/files/shotguncock_0.wav", "https://opengameart.org/content/gun-reload-sounds"],
  birds: ["birds-isaiah658_0.ogg", "https://opengameart.org/sites/default/files/birds-isaiah658_0.ogg", "https://opengameart.org/content/ambient-bird-sounds"],
  river: ["park_ambience_river.wav", "https://opengameart.org/sites/default/files/park_ambience_river.wav", "https://opengameart.org/content/park-ambiences"],
  wind: ["park_ambience_wind.wav", "https://opengameart.org/sites/default/files/park_ambience_wind.wav", "https://opengameart.org/content/park-ambiences"],
  crowd: ["applause-clapping-church-crowd-immersive.wav", "https://opengameart.org/sites/default/files/applause-clapping-church-crowd-immersive.wav", "https://opengameart.org/content/applause-in-a-large-hall-or-church"],
  // v8 (B10, "more realistic sound effects throughout"): footsteps, a landing, swishes, a chest. All CC0.
  steps: ["Fantozzi-footsteps.7z", "https://opengameart.org/sites/default/files/Fantozzi-footsteps.7z", "https://opengameart.org/content/fantozzis-footsteps-grasssand-stone"],
  land: ["jumpland.wav", "https://opengameart.org/sites/default/files/jumpland.wav", "https://opengameart.org/content/jump-landing-sound"],
  swish: ["swishes.zip", "https://opengameart.org/sites/default/files/swishes.zip", "https://opengameart.org/content/swishes-sound-pack"],
  chest: ["open chest_0.wav", "https://opengameart.org/sites/default/files/open%20chest_0.wav", "https://opengameart.org/content/open-chest-sfx"],
};

async function fetchTo(url, file) {
  if (existsSync(file)) return;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

/** A PCM WAV (8/16/24/32-bit int or 32-bit float), mixed to mono. */
function decodeWav(buf) {
  let o = 12;
  let fmt = null;
  while (o < buf.length - 8) {
    const id = buf.toString("ascii", o, o + 4);
    const len = buf.readUInt32LE(o + 4);
    if (id === "fmt ") fmt = { tag: buf.readUInt16LE(o + 8), ch: buf.readUInt16LE(o + 10), rate: buf.readUInt32LE(o + 12), bits: buf.readUInt16LE(o + 22) };
    if (id === "data") {
      const n = Math.floor(len / (fmt.bits / 8) / fmt.ch);
      const out = new Float32Array(n);
      const bps = fmt.bits / 8;
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let c = 0; c < fmt.ch; c++) {
          const p = o + 8 + (i * fmt.ch + c) * bps;
          if (p + bps > buf.length) break;
          if (fmt.tag === 3) s += buf.readFloatLE(p);
          else if (bps === 2) s += buf.readInt16LE(p) / 32768;
          else if (bps === 3) s += buf.readIntLE(p, 3) / 8388608;
          else if (bps === 4) s += buf.readInt32LE(p) / 2147483648;
          else s += (buf[p] - 128) / 128;
        }
        out[i] = s / fmt.ch;
      }
      return { rate: fmt.rate, d: out };
    }
    o += 8 + len + (len & 1);
  }
  throw new Error("no data chunk");
}

async function decode(file) {
  const buf = readFileSync(file);
  if (file.endsWith(".wav")) return decodeWav(buf);
  const ogg = file.endsWith(".ogg");
  const dec = ogg ? new OggVorbisDecoder() : new MPEGDecoder();
  await dec.ready;
  const r = ogg ? await dec.decodeFile(new Uint8Array(buf)) : dec.decode(new Uint8Array(buf));
  dec.free();
  const ch = r.channelData;
  const d = new Float32Array(ch[0].length);
  for (let i = 0; i < d.length; i++) {
    let s = 0;
    for (const c of ch) s += c[i];
    d[i] = s / ch.length;
  }
  return { rate: r.sampleRate, d };
}

/** Resample (linear) to 44.1 kHz: the encoder's rate. */
function to44k(a) {
  if (a.rate === 44100) return a;
  const k = a.rate / 44100;
  const n = Math.floor(a.d.length / k);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * k;
    const j = Math.floor(x);
    d[i] = a.d[j] + ((a.d[j + 1] ?? a.d[j]) - a.d[j]) * (x - j);
  }
  return { rate: 44100, d };
}

/** The n-th shot's onset: where the level leaps after quiet (5 ms windows). */
function onset(a, nth = 0, from = 0) {
  const w = Math.round(a.rate * 0.005);
  const lv = [];
  for (let i = 0; i + w < a.d.length; i += w) {
    let m = 0;
    for (let j = i; j < i + w; j++) m = Math.max(m, Math.abs(a.d[j]));
    lv.push(m);
  }
  const peak = Math.max(...lv);
  let seen = -1;
  let quiet = 99;
  for (let k = Math.round(from * a.rate / w); k < lv.length; k++) {
    if (lv[k] > peak * 0.45 && quiet > 30) {
      seen++;
      if (seen === nth) return Math.max(0, k * w - Math.round(a.rate * 0.004));
      quiet = 0;
    }
    quiet = lv[k] < peak * 0.08 ? quiet + 1 : 0;
  }
  return 0;
}

/** Cut [at, at+len s], fade the tail (and a hair at the head), peak to −1 dBFS. */
function cut(a, at, len, tail = 0.35) {
  const n = Math.min(a.d.length - at, Math.round(len * a.rate));
  const d = a.d.slice(at, at + n);
  let pk = 0;
  for (const v of d) pk = Math.max(pk, Math.abs(v));
  const k = 0.89 / (pk || 1);
  const fi = Math.round(0.002 * a.rate);
  const fo = Math.round(tail * n);
  for (let i = 0; i < n; i++) {
    let g = k;
    if (i < fi) g *= i / fi;
    if (i > n - fo) g *= Math.pow((n - i) / fo, 1.6);
    d[i] *= g;
  }
  return { rate: a.rate, d };
}

/** A loop: [from, from+len], its end cross-faded into its start; RMS to `rms`. */
function loop(a, from, len, rms = 0.12) {
  const total = a.d.length / a.rate;
  len = Math.min(len, total - 0.5);
  from = Math.max(0, Math.min(from, total - len - 0.1));
  const s = Math.round(from * a.rate);
  const n = Math.min(a.d.length - s, Math.round(len * a.rate));
  const x = Math.round(Math.min(1.5, len / 6) * a.rate);
  const d = new Float32Array(n - x);
  for (let i = 0; i < d.length; i++) d[i] = a.d[s + i];
  for (let i = 0; i < x; i++) {
    const u = i / x;
    d[i] = d[i] * u + a.d[s + n - x + i] * (1 - u);
  }
  let sq = 0;
  for (const v of d) sq += v * v;
  const k = Math.min(rms / Math.sqrt(sq / d.length || 1), 4);
  for (let i = 0; i < d.length; i++) d[i] = Math.max(-0.95, Math.min(0.95, d[i] * k));
  return { rate: a.rate, d };
}

function mp3(a, kbps = 96) {
  const enc = new Mp3Encoder(1, a.rate, kbps);
  const pcm = new Int16Array(a.d.length);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(a.d[i] * 32767)));
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152 * 32) {
    const m = enc.encodeBuffer(pcm.subarray(i, i + 1152 * 32));
    if (m.length) parts.push(Buffer.from(m));
  }
  const f = enc.flush();
  if (f.length) parts.push(Buffer.from(f));
  return Buffer.concat(parts);
}

/** An RBJ biquad (low-pass, high-pass or peaking), run in place on a copy. */
function biquad(d, rate, type, f, q = 0.707, db = 0) {
  const w = (2 * Math.PI * f) / rate;
  const cw = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const A = Math.pow(10, db / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === "lp") [b0, b1, b2, a0, a1, a2] = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2, 1 + al, -2 * cw, 1 - al];
  else if (type === "hp") [b0, b1, b2, a0, a1, a2] = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2, 1 + al, -2 * cw, 1 - al];
  else [b0, b1, b2, a0, a1, a2] = [1 + al * A, -2 * cw, 1 - al * A, 1 + al / A, -2 * cw, 1 - al / A];
  const out = new Float32Array(d.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const y = (b0 * d[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = d[i];
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

/** A seeded noise, so a rebuild makes the same files. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * v9 (the owner: "Gunshots should have a heavy cinematic crack and tail"): a recorded shot made into a film one.
 *   crack   the recording, its first `len` s, a lift at `presence` Hz (the snap) and the mud under 90 Hz cut
 *   thump   a sine falling from `sub` to half of it over 0.12 s: the punch in the chest the recording can't carry
 *   weight  a soft saturation over both (louder without clipping)
 *   tail    the shot thrown back by the street: the crack smeared through a decaying noise (an outdoor slap at
 *           25 ms, then a long darkening tail of `tail` s), well under the shot
 * Then evened to −1 dBFS.
 */
function cinematic(a, o) {
  const { len, sub = 60, subGain = 0.5, presence = 2800, presenceDb = 4, drive = 1.6, tail = 1.2, tailGain = 0.22, tailLp = 2600, seed = 1 } = o;
  const R = a.rate;
  const n0 = Math.min(a.d.length, Math.round(len * R));
  let crack = a.d.slice(0, n0);
  const fo = Math.round(n0 * 0.35);
  for (let i = n0 - fo; i < n0; i++) crack[i] *= Math.pow((n0 - i) / fo, 1.5);
  crack = biquad(crack, R, "hp", 90, 0.7);
  crack = biquad(crack, R, "peak", presence, 0.9, presenceDb);
  let pk = 0;
  for (const v of crack) pk = Math.max(pk, Math.abs(v));
  for (let i = 0; i < crack.length; i++) crack[i] /= pk || 1;
  const total = n0 + Math.round(tail * R);
  const out = new Float32Array(total);
  out.set(crack);
  // The thump.
  const tn = Math.round(0.16 * R);
  let ph = 0;
  for (let i = 0; i < tn; i++) {
    const u = i / tn;
    const f = sub * (1 - 0.5 * Math.min(1, u / 0.75));
    ph += (2 * Math.PI * f) / R;
    const env = Math.min(1, i / (0.002 * R)) * Math.exp(-u * 5.5);
    out[i] += Math.sin(ph) * env * subGain;
  }
  // The tail: an impulse of decaying noise (a slap, then a long darkening wash), the crack's first 60 ms through it.
  const rnd = seeded(seed);
  const irN = Math.round(tail * R);
  let ir = new Float32Array(irN);
  const slap = Math.round(0.025 * R);
  for (let i = 0; i < irN; i++) {
    const u = i / irN;
    ir[i] = (rnd() * 2 - 1) * Math.exp(-u * 4.2) * (i < slap ? 0.25 : 1) * (i >= slap && i < slap + Math.round(0.012 * R) ? 2.2 : 1);
  }
  ir = biquad(ir, R, "lp", tailLp, 0.6);
  const exN = Math.min(crack.length, Math.round(0.06 * R));
  // A sparse convolution: the excitation every 4th sample (a shot's wash needs no more), the IR in full.
  const wet = new Float32Array(total);
  for (let j = 0; j < exN; j += 4) {
    const x = crack[j] * 4;
    if (Math.abs(x) < 1e-4) continue;
    for (let i = 0; i < irN && j + i < total; i++) wet[j + i] += x * ir[i];
  }
  let wpk = 0;
  for (const v of wet) wpk = Math.max(wpk, Math.abs(v));
  for (let i = 0; i < total; i++) out[i] += (wet[i] / (wpk || 1)) * tailGain;
  // Weight: a soft clip, then the peak to −1 dBFS; a hair of fade at the very end.
  let opk = 0;
  for (let i = 0; i < total; i++) {
    out[i] = Math.tanh(out[i] * drive) / Math.tanh(drive);
    opk = Math.max(opk, Math.abs(out[i]));
  }
  const end = Math.round(0.05 * R);
  for (let i = 0; i < total; i++) {
    let g = 0.89 / (opk || 1);
    if (i > total - end) g *= (total - i) / end;
    out[i] *= g;
  }
  return { rate: R, d: out };
}

for (const [, [file, url]] of Object.entries(SRC)) await fetchTo(url, join(IN, file));
for (const z of ["sounds.zip", "25-CC0-bang-sfx.zip", "swishes.zip", "kenney_interfaceSounds.zip", "sfx_breaking_and_falling.zip", "100-CC0-wood-metal-SFX.zip"])
  execFileSync("unzip", ["-o", "-q", join(IN, z), "-d", join(IN, z.replace(".zip", ""))]);
// (A 7z: macOS's bsdtar reads it.)
for (const [z, d] of [["Fantozzi-footsteps.7z", "fantozzi"], ["ffsl.7z", "ffsl"]]) {
  mkdirSync(join(IN, d), { recursive: true });
  if (d !== "ffsl" || !existsSync(join(IN, "ffsl/Prepared SFX Library"))) execFileSync("bsdtar", ["-xf", join(IN, z), "-C", join(IN, d)]);
}
const P = (f) => join(IN, f);
/** Above 44.1 kHz (the firearm library is 96 kHz), low-passed twice at 18 kHz first: nothing folds back. */
const aa = (a) => (a.rate > 44100 ? { rate: a.rate, d: biquad(biquad(a.d, a.rate, "lp", 18000), a.rate, "lp", 18000) } : a);
const L = async (f) => to44k(aa(await decode(f)));

const made = {};
const credits = ["LOOTLINE: recorded sound effects, all CC0 (public domain) from OpenGameArt.org.", "Thanks to cicifyre for the voice lines (credit appreciated, not required).", ""];
const put = (name, a, src, kbps) => {
  const b = mp3(a, kbps);
  writeFileSync(join(OUT, `${name}.mp3`), b);
  made[name] = `${name}.mp3`;
  credits.push(`${name}.mp3  from ${src}`);
  console.log(name.padEnd(14), `${(a.d.length / a.rate).toFixed(2)} s`, `${(b.length / 1024).toFixed(0)} KB`);
};

// Guns (v9): real ones (the firearm library's near takes), made cinematic; and each at mid distance as it was
// recorded, for shots heard from far off (the game picks it by distance).
const FF = (gun, f) => P(`ffsl/Prepared SFX Library/${gun}/${f}`);
const GUN_TAKES = {
  // kind: [library folder, near take, mid take, the cinematic chain's settings]
  pistol: ["1911", "A_42P.wav", "A_34P.wav", { len: 0.7, sub: 78, subGain: 0.45, presence: 3200, presenceDb: 4, drive: 1.8, tail: 1.0, tailGain: 0.18, seed: 1 }],
  rifle: ["AR-15", "D_32P.wav", "D_24P.wav", { len: 0.8, sub: 64, subGain: 0.55, presence: 2800, presenceDb: 4, drive: 1.8, tail: 1.3, tailGain: 0.22, seed: 2 }],
  smg: ["Carl Gustav M45", "G_31P.wav", "G_20P.wav", { len: 0.45, sub: 82, subGain: 0.4, presence: 3400, presenceDb: 3, drive: 1.6, tail: 0.8, tailGain: 0.15, seed: 3 }],
  shotgun: ["Nova", "O_21P.wav", "O_17P.wav", { len: 1.0, sub: 50, subGain: 0.7, presence: 2200, presenceDb: 3, drive: 2.0, tail: 1.6, tailGain: 0.26, seed: 4 }],
  dmr: ["Tikka", "W_29P.wav", "W_24P.wav", { len: 1.1, sub: 52, subGain: 0.65, presence: 2600, presenceDb: 5, drive: 2.0, tail: 2.0, tailGain: 0.3, seed: 5 }],
  lmg: ["AK-47", "C_28P.wav", "C_31P.wav", { len: 0.7, sub: 58, subGain: 0.6, presence: 2500, presenceDb: 4, drive: 1.9, tail: 1.2, tailGain: 0.2, seed: 6 }],
};
for (const [kind, [gun, near, mid, o]] of Object.entries(GUN_TAKES)) {
  const a = await L(FF(gun, near));
  const at = onset(a);
  put(`gun-${kind}`, cinematic({ rate: a.rate, d: a.d.slice(at) }, o), `${SRC.ffsl[2]}: ${gun}, ${near} (near), made cinematic`, 112);
  const f = await L(FF(gun, mid));
  put(`gun-${kind}-far`, cut(f, onset(f), Math.min(1.6, f.d.length / f.rate - onset(f) / f.rate), 0.55), `${SRC.ffsl[2]}: ${gun}, ${mid} (mid distance)`, 80);
}
// The reloads, the blast.
const rl = await L(P("reload.wav"));
put("reload", cut(rl, 0, Math.min(2.2, rl.d.length / rl.rate), 0.15), SRC.reload[2], 80);
const ar = await L(P("assaultriflereload1_0.wav"));
put("reload-rifle", cut(ar, 0, Math.min(2.4, ar.d.length / ar.rate), 0.15), SRC.arReload[2], 80);
// v9: taking a gun off the ground: its first rattle (the magazine seated), short.
put("pickup-gun", cut(ar, onset(ar), 0.42, 0.45), `${SRC.arReload[2]} (its first rattle)`, 64);
const pump = await L(P("shotguncock_0.wav"));
put("pump", cut(pump, 0, Math.min(1.2, pump.d.length / pump.rate), 0.2), SRC.pump[2], 80);
const boom = await L(P("25-CC0-bang-sfx/cannon_01.ogg"));
// v9: the blast made cinematic too: a deep sub drop under it and a long rolling tail.
const bat = onset(boom);
put("explosion", cinematic({ rate: boom.rate, d: boom.d.slice(bat) }, { len: 1.6, sub: 42, subGain: 0.9, presence: 1800, presenceDb: 2, drive: 2.2, tail: 2.6, tailGain: 0.34, tailLp: 1500, seed: 7 }), `${SRC.bangs[2]}, made cinematic`, 112);

// v9: where a round strikes, by what it strikes (the bullet holes' surfaces): stone and plaster crack and spit
// grit, metal rings, wood knocks, earth thuds. A few takes each, short.
const HB = (f) => P(`sfx_breaking_and_falling/${f}`);
const WM = (f) => P(`100-CC0-wood-metal-SFX/${f}`);
const grit = await L(HB("bfh1_rock_falling_03.ogg"));
const impacts = {
  concrete: [HB("bfh1_hit_04.ogg"), HB("bfh1_hit_10.ogg"), HB("bfh1_hit_11.ogg")],
  metal: [WM("metal_hit_01.ogg"), WM("metal_hit_04.ogg"), HB("bfh1_metal_hit_02.ogg")],
  wood: [WM("wood_hit_01.ogg"), WM("wood_hit_03.ogg")],
  soil: [HB("bfh1_hit_02.ogg"), HB("bfh1_hit_07.ogg")],
};
for (const [kind, files] of Object.entries(impacts)) {
  let k = 0;
  for (const f of files) {
    const a = await L(f);
    const at = onset(a);
    const len = kind === "metal" ? 0.5 : kind === "soil" ? 0.3 : 0.32;
    const c = cut(a, at, Math.min(len, a.d.length / a.rate - at / a.rate), 0.5);
    // Stone: the grit falling after the crack.
    if (kind === "concrete") {
      const g0 = onset(grit);
      for (let i = 0; i < c.d.length; i++) {
        const j = g0 + i - Math.round(0.025 * c.rate);
        if (j >= g0 && j < grit.d.length) c.d[i] += grit.d[j] * 0.35 * Math.max(0, 1 - i / c.d.length);
      }
    }
    // Earth: the high end off (a thud, not a crack).
    if (kind === "soil") c.d = biquad(c.d, c.rate, "lp", 1600, 0.7);
    put(`impact-${kind}-${++k}`, cut(c, 0, c.d.length / c.rate, 0.3), kind === "metal" || kind === "wood" ? SRC.woodMetal[2] : SRC.hits[2], 64);
  }
}

// v11 (row 12, the owner: "bullets falling to the ground and making sound"): spent cases landing. Brass: rubberduck's
// metal hits pitched up an octave and more (a small case rings high and short), a second bounce under the first;
// a shotgun's hull: a wood knock pitched up (plastic taps, it doesn't ring).
{
  const brass = [WM("metal_hit_02.ogg"), WM("metal_hit_03.ogg"), WM("metal_hit_05.ogg")];
  let k = 0;
  for (const f of brass) {
    const a = await L(f);
    const hi = slower({ rate: a.rate, d: a.d.slice(onset(a)) }, 2.3 + k * 0.25);
    const one = cut(hi, 0, Math.min(0.22, hi.d.length / hi.rate), 0.6);
    const at = Math.round((0.075 + k * 0.012) * one.rate);
    const d = new Float32Array(at + one.d.length);
    d.set(one.d);
    for (let i = 0; i < one.d.length; i++) d[at + i] += one.d[i] * 0.38;
    put(`casing-${++k}`, cut({ rate: one.rate, d: biquad(d, one.rate, "hp", 1800) }, 0, d.length / one.rate, 0.4), SRC.woodMetal[2], 64);
  }
  k = 0;
  for (const f of [WM("wood_hit_01.ogg"), WM("wood_hit_03.ogg"), WM("wood_hit_01.ogg")]) {
    const a = await L(f);
    const hi = slower({ rate: a.rate, d: a.d.slice(onset(a)) }, 1.7 + k * 0.3);
    put(`casing-hull-${++k}`, cut(hi, 0, Math.min(0.12, hi.d.length / hi.rate), 0.5), SRC.woodMetal[2], 64);
  }
}

// v9 (the owner: "UI sounds should feel tactile and premium"): Kenney's interface sounds for the menus' taps, the
// hit marker's tick, a confirm and a back; and the pickup of a gun: the rifle reload's first rattle.
const KI = (f) => P(`kenney_interfaceSounds/Audio/${f}`);
// (Kenney's "click" files are 10 ms ticks; the toggles, a firm physical press, are fuller.)
for (const [name, f] of [["ui-select", "select_003.ogg"], ["ui-confirm", "confirmation_001.ogg"], ["ui-back", "back_003.ogg"], ["ui-tick", "tick_004.ogg"]]) {
  // (Short as they are, the silence round them is trimmed, not cut at a transient: a click is all transient.)
  const a = trimVoice(await L(KI(f)));
  put(name, cut(a, 0, Math.min(0.6, a.d.length / a.rate), 0.25), SRC.ui[2], 64);
}
// v11 (the owner: "beep sound when i click a button should be changed to a mouse click sound"): the toggle (a 90 ms
// tone at 1.5 kHz) read as a beep. A mouse click instead: Kenney's switch_001 is a real switch's press and release
// (two bright clicks 105 ms apart, each gone in 12 ms); the release comes closer and softer, as a mouse button's does.
{
  const sw = await L(KI("switch_001.ogg"));
  const R = sw.rate;
  const press = sw.d.slice(0, Math.round(0.05 * R));
  const rel = sw.d.slice(Math.round(0.1 * R), Math.round(0.16 * R));
  const at = Math.round(0.062 * R);
  const d = new Float32Array(at + rel.length);
  d.set(press);
  for (let i = 0; i < rel.length; i++) d[at + i] += rel[i] * 0.5;
  const a = trimVoice({ rate: R, d });
  put("ui-tap", cut(a, 0, a.d.length / R, 0.2), SRC.ui[2], 64);
}
// The world's loops.
const birds = await L(P("birds-isaiah658_0.ogg"));
put("loop-birds", loop(birds, 2, 24, 0.1), SRC.birds[2], 64);
put("loop-gulls", loop(birds, 30, 18, 0.1), SRC.birds[2], 64);
const river = await L(P("park_ambience_river.wav"));
put("loop-water", loop(river, 2, 20, 0.12), SRC.river[2], 64);
const wind = await L(P("park_ambience_wind.wav"));
put("loop-turbine", loop(wind, 2, 16, 0.12), SRC.wind[2], 64);
const crowd = await L(P("applause-clapping-church-crowd-immersive.wav"));
put("loop-crowd", loop(crowd, 1, 14, 0.12), SRC.crowd[2], 64);
// v6 max: the body's effort sounds (the owner: "the sound a human makes when they jump, like they are using
// their energy"). A woman's short "hah!" shouts, CC0: cicifyre's Female RPG Voice Starter Pack (OpenGameArt),
// its "attack" lines. Pitched down (and so a touch longer) from a light voice to an adult soldier's. The host
// throttles the 8.8 MB zip, so the lines are taken from whatever part of it arrived (a zip's files come in
// order, each whole): tools/audio/in/sfx/rpgvoice/attack{1,2,3}.wav.
const VOICE_PAGE = "https://opengameart.org/content/female-rpg-voice-starter-pack (cicifyre, CC0)";
/** Resample by k (< 1: lower and longer), as a tape played slower. */
function slower(a, k) {
  const n = Math.floor(a.d.length / k);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * k;
    const j = Math.floor(x);
    d[i] = a.d[j] + ((a.d[j + 1] ?? a.d[j]) - a.d[j]) * (x - j);
  }
  return { rate: a.rate, d };
}
/** Trim the silence before the voice and after it (−40 dB), a 4 ms lead kept. */
function trimVoice(a) {
  let pk = 0;
  for (const v of a.d) pk = Math.max(pk, Math.abs(v));
  const th = pk * 0.01;
  let i0 = 0;
  while (i0 < a.d.length && Math.abs(a.d[i0]) < th) i0++;
  let i1 = a.d.length - 1;
  while (i1 > i0 && Math.abs(a.d[i1]) < th) i1--;
  return { rate: a.rate, d: a.d.slice(Math.max(0, i0 - Math.round(0.004 * a.rate)), i1 + 1) };
}
const rpg = (f) => join(IN, "rpgvoice", f);
if (existsSync(rpg("attack1.wav"))) {
  // Three takes, each lower by its own amount so they don't sound like one clip.
  const ks = { "voice-jump": ["attack1.wav", 0.78], "voice-jump2": ["attack3.wav", 0.9], "voice-jump3": ["attack2.wav", 0.8] };
  for (const [name, [f, k]] of Object.entries(ks)) {
    const a = slower(trimVoice(await L(rpg(f))), k);
    put(name, cut(a, 0, a.d.length / a.rate, 0.3), VOICE_PAGE, 64);
  }
  // The melee swing's grunt: the deepest take, shorter.
  const sw = slower(trimVoice(await L(rpg("attack3.wav"))), 0.82);
  put("voice-swing", cut(sw, 0, Math.min(0.36, sw.d.length / sw.rate), 0.4), VOICE_PAGE, 64);
}

// v8 (B10): the body's sounds, recorded. Footsteps on stone (concrete, tarmac, tiles) and on sand (sand, grass,
// earth), six takes each, left and right feet, each cut at its heel strike and kept short. The landing: boots on
// the ground. Swishes: a melee swing's whoosh (and, played fast and short, a round going past your head).
// The chest: a heavy lid and its hinge.
const FZ = (f) => join(IN, "fantozzi/Fantozzi-footsteps/ogg", f);
let n = 0;
for (const surf of ["Stone", "Sand"]) {
  n = 0;
  for (const side of ["L", "R"])
    for (const k of [1, 2, 3]) {
      const a = await L(FZ(`Fantozzi-${surf}${side}${k}.ogg`));
      put(`step-${surf.toLowerCase()}-${++n}`, cut(a, onset(a), Math.min(0.34, a.d.length / a.rate - onset(a) / a.rate), 0.5), SRC.steps[2], 64);
    }
}
const jl = await L(P("jumpland.wav"));
put("land", cut(jl, onset(jl), Math.min(0.5, jl.d.length / jl.rate - onset(jl) / jl.rate), 0.5), SRC.land[2], 64);
for (const [name, f] of [["swish-1", "swish-2.wav"], ["swish-2", "swish-5.wav"], ["swish-3", "swish-9.wav"]]) {
  const a = trimVoice(await L(P(`swishes/swishes/${f}`)));
  put(name, cut(a, 0, Math.min(0.45, a.d.length / a.rate), 0.4), SRC.swish[2], 64);
}
const ch = trimVoice(await L(P("open chest_0.wav")));
put("chest-open", cut(ch, 0, Math.min(2.2, ch.d.length / ch.rate), 0.3), SRC.chest[2], 80);

// The club: a stretch of a downloaded track (the music tool's), mono.
const club = join(here, "../../assets-site/music/rush.mp3");
if (existsSync(club)) put("loop-club", loop(await L(club), 30, 32, 0.16), "music/rush.mp3 (Centurion_of_war, Agressive Action, CC0)", 64);

writeFileSync(join(OUT, "manifest.json"), JSON.stringify({ sounds: made }, null, 1));
writeFileSync(join(OUT, "CREDITS.txt"), credits.join("\n") + "\n");
