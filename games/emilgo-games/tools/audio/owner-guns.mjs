// 8 Dec 2026 night (E5, the owner: "i have also sent an audio sound of the real gun sound i need you to replace with
// the guns ... and for the rifle i want a realistic sci-fi gun sound"). Run after tools/audio/sfx.mjs (it writes the
// same files):
//
//   node tools/audio/owner-guns.mjs [path to the owner's shot]   (default: ../../assets/video/gun-rifle.mp3)
//
// The owner's recording (one shot, its ring-out, then a few mechanical clicks) is cut to the shot and its tail and
// becomes every gun but the rifle, each a little apart (the SMG and LMG shorter and quicker, the DMR and shotgun
// deeper). The rifle is a sci-fi shot made here: the owner's shot underneath for weight, a falling plasma "pew" on
// two detuned voices, an electric crackle at the muzzle, a sub thump and a filtered tail. Each also gets its far
// take (gun-<kind>-far: the crack gone, the boom and a slap back off the buildings). MP3s into assets-site/lib/sfx/.

import { MPEGDecoder } from "mpg123-decoder";
import { Mp3Encoder } from "@breezystack/lamejs";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = process.argv[2] ?? join(here, "../../../../assets/video/gun-rifle.mp3");
const OUT = join(here, "../../assets-site/lib/sfx");

const dec = new MPEGDecoder();
await dec.ready;
const d = dec.decode(new Uint8Array(readFileSync(SRC)));
dec.free();
const RATE = d.sampleRate;
const ch = d.channelData;
const src = new Float32Array(ch[0].length);
for (let i = 0; i < src.length; i++) src[i] = ch.length > 1 ? (ch[0][i] + ch[1][i]) / 2 : ch[0][i];

/** The shot: from its first loud sample, `len` s, faded out over the last `fade` s. */
function cut(len, fade) {
  let s = 0;
  while (s < src.length && Math.abs(src[s]) < 0.05) s++;
  s = Math.max(0, s - Math.round(0.002 * RATE));
  const n = Math.min(src.length - s, Math.round(len * RATE));
  const out = new Float32Array(n);
  const f0 = n - Math.round(fade * RATE);
  for (let i = 0; i < n; i++) out[i] = src[s + i] * (i < f0 ? 1 : Math.cos(((i - f0) / (n - f0)) * Math.PI * 0.5) ** 2);
  return out;
}

/** Played `rate` times as fast (pitch and length together, as a tape). */
function speed(x, rate) {
  const n = Math.floor(x.length / rate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * rate;
    const k = Math.floor(p);
    const f = p - k;
    out[i] = (x[k] ?? 0) * (1 - f) + (x[k + 1] ?? 0) * f;
  }
  return out;
}

/** One-pole low/high pass, `poles` deep. */
function lp(x, hz, poles = 2) {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  let y = Float32Array.from(x);
  for (let p = 0; p < poles; p++) {
    let z = 0;
    for (let i = 0; i < y.length; i++) y[i] = z += a * (y[i] - z);
  }
  return y;
}
function hp(x, hz) {
  const l = lp(x, hz, 1);
  return x.map((v, i) => v - l[i]);
}

function mix(len, ...parts) {
  const out = new Float32Array(Math.round(len * RATE));
  for (const [x, g, at = 0] of parts) {
    const o = Math.round(at * RATE);
    for (let i = 0; i < x.length && o + i < out.length; i++) out[o + i] += x[i] * g;
  }
  return out;
}

/** Peak to −1 dBFS, a soft knee over the top (a gunshot is all transient). */
function finish(x, peakTo = 0.89) {
  let pk = 0;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  const k = peakTo / (pk || 1);
  return x.map((v) => Math.tanh(v * k * 1.1) / Math.tanh(1.1));
}

/** The far take: the crack gone (low pass), quieter in front, a slap back off the walls. */
function far(x) {
  const body = lp(x, 900, 3);
  return finish(mix(x.length / RATE + 0.35, [body, 1], [lp(body, 600, 2), 0.45, 0.17], [lp(body, 450, 2), 0.22, 0.31]), 0.7);
}

// ── The sci-fi rifle ──
function scifi() {
  const len = 0.75;
  const n = Math.round(len * RATE);
  let noiseSeed = 7;
  const rnd = () => ((noiseSeed = (noiseSeed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  // The plasma "pew": a sweep falling fast (2.6 kHz → 170 Hz), two voices a fifth apart, a quick vibrato.
  const pew = new Float32Array(n);
  let ph1 = 0;
  let ph2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = 170 + 2430 * Math.exp(-t / 0.045);
    const vib = 1 + 0.04 * Math.sin(2 * Math.PI * 38 * t);
    ph1 += (2 * Math.PI * f * vib) / RATE;
    ph2 += (2 * Math.PI * f * 1.5 * vib) / RATE;
    const env = Math.min(1, t / 0.002) * Math.exp(-t / 0.09);
    // a touch of square in it (harmonics: the "energy" edge)
    const sq = Math.tanh(Math.sin(ph1) * 3.2);
    pew[i] = (0.7 * sq + 0.35 * Math.sin(ph2)) * env;
  }
  // The electric crackle at the muzzle: bright noise chopped into 4–7 ms bursts over the first 70 ms.
  const crackle = new Float32Array(n);
  let gate = 1;
  let next = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    if (i >= next) {
      gate = Math.random() < 0.6 ? 1 : 0.15;
      next = i + Math.round((0.004 + Math.random() * 0.003) * RATE);
    }
    crackle[i] = rnd() * gate * Math.exp(-t / 0.03);
  }
  const crack = hp(crackle, 3500);
  // The sub thump: 58 Hz falling to 38, 160 ms.
  const sub = new Float32Array(n);
  let ps = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    ps += (2 * Math.PI * (38 + 20 * Math.exp(-t / 0.05))) / RATE;
    sub[i] = Math.sin(ps) * Math.min(1, t / 0.003) * Math.exp(-t / 0.07);
  }
  // A filtered tail (its room), and the owner's real shot underneath for weight, the crack dulled.
  const tailN = new Float32Array(n);
  for (let i = 0; i < n; i++) tailN[i] = rnd() * Math.exp(-(i / RATE) / 0.22) * Math.min(1, i / RATE / 0.02);
  const real = lp(cut(0.6, 0.3), 2200, 2);
  return finish(mix(len, [pew, 0.55], [crack, 0.35], [sub, 0.75], [lp(tailN, 1400, 2), 0.18], [real, 0.6]));
}

function encode(x) {
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  const enc = new Mp3Encoder(1, RATE, 96);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152 * 32) {
    const m = enc.encodeBuffer(pcm.subarray(i, i + 1152 * 32));
    if (m.length) parts.push(Buffer.from(m));
  }
  const f = enc.flush();
  if (f.length) parts.push(Buffer.from(f));
  return Buffer.concat(parts);
}

const shot = cut(0.9, 0.35);
const GUNS = {
  pistol: finish(shot),
  smg: finish(speed(cut(0.42, 0.2), 1.1)),
  lmg: finish(speed(cut(0.5, 0.22), 0.95)),
  dmr: finish(speed(shot, 0.86)),
  shotgun: finish(mix(1.1, [speed(shot, 0.78), 1], [lp(speed(shot, 0.6), 400, 2), 0.7])),
  rifle: scifi(),
};
for (const [kind, x] of Object.entries(GUNS)) {
  writeFileSync(join(OUT, `gun-${kind}.mp3`), encode(x));
  writeFileSync(join(OUT, `gun-${kind}-far.mp3`), encode(far(x)));
  console.log(`gun-${kind}`, (x.length / RATE).toFixed(2), "s");
}
