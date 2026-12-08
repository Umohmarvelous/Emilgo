// The game's music. v9 (the owner: "the background music to sound like an epic Marvel action movie and COD Mobile.
// Heavy epic drums, high-class orchestral instruments, and intense cinematic energy ... 10 new, completely
// royalty-free (CC0) cinematic tracks ... based on game state"): ten CC0 orchestral and trailer pieces from
// OpenGameArt, one per state. This fetches each (cached in tools/audio/in/cine/), decodes it (WASM; WAV of any
// depth), evens the loudness, cuts a long one to its loop length with soft ends, folds it to mono 32 kHz (a phone
// decodes the whole track up front so it can never skip: mono keeps that under 30 MB) and encodes MP3 into
// assets-site/music/, which the site serves (the EMILGO app's copy streams from it).
//
//   node tools/audio/music.mjs
//
//   lobby     the lobby and menus                   menu      the room, loading
//   heroic    a match (C13: the one match track)   explore / explore2 / rush   kept (the car radio plays rush)
//   final     the final circle                      dead      knocked out for good, watching the rest
//   ending    the results after a win               victory / defeat   the stings at the end

import { MPEGDecoder } from "mpg123-decoder";
import { OggVorbisDecoder } from "@wasm-audio-decoders/ogg-vorbis";
import { Mp3Encoder } from "@breezystack/lamejs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const IN = join(here, "in/cine");
const OUT = join(here, "../../assets-site/music");
mkdirSync(IN, { recursive: true });
mkdirSync(OUT, { recursive: true });

const OGA = "https://opengameart.org/content/";
const F = "https://opengameart.org/sites/default/files/";
const CC0 = "CC0";
/**
 * [game name, file URL, page, artist, title, licence, seconds to keep (0: all), start offset s, fade in s, fade out s]
 * A loop made to loop ("loop" in its title) keeps hard ends (the player overlaps them); the rest fade.
 */
export const TRACKS = [
  ["lobby", `${F}Generic%20Trailer%20Music_0.mp3`, `${OGA}generic-trailer-music`, "Emma_MA", "Generic Trailer Music", CC0, 0, 0, 0.3, 2.5],
  ["menu", `${F}Juhani%20Junkala%20-%20JRPG%20Theme%20%5BLoop%20Ready%5D_0.ogg`, `${OGA}jrpg-trailer-theme`, "Juhani Junkala", "JRPG Trailer / Theme [Loop Ready]", CC0, 0, 0, 0.01, 0.02],
  ["explore", `${F}determined_pursuit_loop.wav`, `${OGA}determined-pursuit-epic-orchestra-loop`, "Emma_MA", "Determined Pursuit (epic orchestra loop)", CC0, 0, 0, 0.01, 0.02],
  ["explore2", `${F}Unsolicited%20trailer%20music%20loop%20edit.wav`, `${OGA}unsolicited-trailer-music`, "Emma_MA", "Unsolicited trailer music (loop edit)", CC0, 0, 0, 0.01, 0.02],
  ["rush", `${F}12_0.ogg`, `${OGA}agressive-action`, "Centurion_of_war", "Agressive Action", CC0, 0, 0, 0.05, 1.5],
  ["final", `${F}Juhani%20Junkala%20-%20Epic%20Boss%20Battle%20%5BSeamlessly%20Looping%5D.wav`, `${OGA}boss-battle-music`, "Juhani Junkala", "Epic Boss Battle [Seamlessly Looping]", CC0, 0, 0, 0.01, 0.02],
  ["dead", `${F}Lament%20of%20the%20War%20-%20MP3%20Preview_0.mp3`, `${OGA}laments-of-the-war`, "Cethiel", "Laments of the War", CC0, 150, 0, 0.5, 4],
  ["ending", `${F}ChoirChordsBassMaster.wav`, `${OGA}epic-endgame-cinematic`, "cynicmusic", "Epic Endgame Cinematic", CC0, 0, 0, 0.2, 2.5],
  // 8 Dec 2026 (C13, the owner: "a more heroic background music only when i am playing the game"): the match's one
  // track (lobby and menus keep theirs). Strings and horns over drums.
  ["heroic", `${F}battleThemeA.mp3`, `${OGA}battle-theme-a`, "cynicmusic", "Battle Theme A", CC0, 0, 0, 0.01, 0.02],
  ["victory", `${F}Heavy_ConceptB.wav`, `${OGA}victory-fanfare-short`, "cynicmusic", "Victory Fanfare Short", CC0, 0, 0, 0.01, 0.6],
  ["defeat", `${F}Sinister%20Boss%20Appears.wav`, `${OGA}sinister-boss-appears`, "cynicmusic", "Sinister Boss Appears! (its first 9 s)", CC0, 9, 0, 0.01, 2.5],
];

async function fetchTo(url, file) {
  if (existsSync(file)) return readFileSync(file);
  for (let k = 0; k < 4; k++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      writeFileSync(file, b);
      return b;
    } catch (e) {
      console.warn("retry", url, e.message);
    }
  }
  throw new Error(`could not fetch ${url}`);
}

function decodeWav(buf) {
  // PCM (8/16/24/32-bit) or 32-bit float: find the fmt and data chunks.
  let o = 12;
  let ch = 2, rate = 44100, bits = 16, fmt = 1, data = null;
  while (o + 8 <= buf.length) {
    const id = buf.toString("latin1", o, o + 4);
    const len = buf.readUInt32LE(o + 4);
    if (id === "fmt ") {
      fmt = buf.readUInt16LE(o + 8);
      ch = buf.readUInt16LE(o + 10);
      rate = buf.readUInt32LE(o + 12);
      bits = buf.readUInt16LE(o + 22);
    } else if (id === "data") data = buf.subarray(o + 8, Math.min(buf.length, o + 8 + len));
    o += 8 + len + (len & 1);
  }
  const bytes = bits / 8;
  const n = Math.floor(data.length / (bytes * ch));
  const out = [new Float32Array(n), new Float32Array(n)];
  const read = (at) =>
    fmt === 3 ? data.readFloatLE(at) : bits === 16 ? data.readInt16LE(at) / 32768 : bits === 24 ? data.readIntLE(at, 3) / 8388608 : bits === 32 ? data.readInt32LE(at) / 2147483648 : (data[at] - 128) / 128;
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) out[c][i] = read(i * ch * bytes + Math.min(c, ch - 1) * bytes);
  return { rate, ch: out };
}

async function decode(buf, url) {
  if (url.endsWith(".wav")) return decodeWav(buf);
  const dec = url.endsWith(".ogg") ? new OggVorbisDecoder() : new MPEGDecoder();
  await dec.ready;
  const out = url.endsWith(".ogg") ? await dec.decodeFile(new Uint8Array(buf)) : dec.decode(new Uint8Array(buf));
  dec.free();
  const ch = out.channelData.length >= 2 ? [out.channelData[0], out.channelData[1]] : [out.channelData[0], out.channelData[0]];
  return { rate: out.sampleRate, ch };
}

/** Trim silence at both ends, keep [from, from+len], normalise to −1 dBFS peak / about −16 LUFS-ish RMS, fade the ends. */
function shape(a, from = 0, len = 0, fadeIn = 0.04, fadeOut = 1.5) {
  const n = a.ch[0].length;
  const loud = (i) => Math.max(Math.abs(a.ch[0][i]), Math.abs(a.ch[1][i]));
  let s = 0;
  while (s < n && loud(s) < 0.003) s++;
  let e = n - 1;
  while (e > s && loud(e) < 0.003) e--;
  s = Math.min(e, s + Math.round(from * a.rate));
  if (len > 0) e = Math.min(e, s + Math.round(len * a.rate));
  const L = a.ch[0].slice(s, e);
  const R = a.ch[1].slice(s, e);
  let peak = 0;
  let sq = 0;
  for (let i = 0; i < L.length; i++) {
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    sq += L[i] * L[i] + R[i] * R[i];
  }
  const rms = Math.sqrt(sq / (2 * L.length));
  // Aim for an RMS of 0.14 (a game score sits under the effects), never past −1 dBFS.
  const k = Math.min(0.89 / (peak || 1), 0.14 / (rms || 1));
  const fi = Math.round(fadeIn * a.rate);
  const fo = Math.round(fadeOut * a.rate);
  for (let i = 0; i < L.length; i++) {
    let g = k;
    if (i < fi) g *= i / fi;
    if (i > L.length - fo) g *= (L.length - i) / fo;
    L[i] *= g;
    R[i] *= g;
  }
  return { rate: a.rate, ch: [L, R] };
}

/** An RBJ low-pass, run in place. */
function lowpass(x, rate, f, q = 0.707) {
  const w = (2 * Math.PI * f) / rate;
  const al = Math.sin(w) / (2 * q);
  const cw = Math.cos(w);
  const a0 = 1 + al;
  const b0 = (1 - cw) / 2 / a0;
  const b1 = (1 - cw) / a0;
  const a1 = (-2 * cw) / a0;
  const a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
}

/** Fold to mono and bring down to 32 kHz: low-passed at 14.5 kHz first (two passes: nothing folds back), then interpolated. */
function mono32(a) {
  const R = 32000;
  const m = new Float32Array(a.ch[0].length);
  for (let i = 0; i < m.length; i++) m[i] = (a.ch[0][i] + a.ch[1][i]) / 2;
  if (a.rate > R) {
    lowpass(m, a.rate, 14500);
    lowpass(m, a.rate, 14500);
  }
  const step = a.rate / R;
  const n = Math.floor(m.length / step);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = i * step;
    const k = Math.floor(f);
    const u = f - k;
    out[i] = m[k] * (1 - u) + m[Math.min(m.length - 1, k + 1)] * u;
  }
  return { rate: R, data: out };
}

function encode(a, kbps) {
  const enc = new Mp3Encoder(1, a.rate, kbps);
  const o = new Int16Array(a.data.length);
  for (let i = 0; i < o.length; i++) o[i] = Math.max(-32768, Math.min(32767, Math.round(a.data[i] * 32767)));
  const parts = [];
  const B = 1152 * 64;
  for (let i = 0; i < o.length; i += B) {
    const m = enc.encodeBuffer(o.subarray(i, i + B));
    if (m.length) parts.push(Buffer.from(m));
  }
  const f = enc.flush();
  if (f.length) parts.push(Buffer.from(f));
  return Buffer.concat(parts);
}

const credits = ["LOOTLINE: the music. Every track is CC0 (public domain) from OpenGameArt.org; no credit is required, it is listed for the record.", ""];
const list = [];
for (const [name, url, page, artist, title, lic, keep, from, fadeIn, fadeOut] of TRACKS) {
  const src = join(IN, decodeURIComponent(url.split("/").pop()));
  const buf = await fetchTo(url, src);
  const a = await decode(buf, url);
  const s = mono32(shape(a, from, keep, fadeIn, fadeOut));
  const mp3 = encode(s, 80);
  writeFileSync(join(OUT, `${name}.mp3`), mp3);
  const secs = s.data.length / s.rate;
  list.push({ name, title, artist, page, licence: lic, seconds: Math.round(secs), bytes: mp3.length });
  credits.push(`${name}.mp3  "${title}" by ${artist}, ${lic}. ${page}`);
  console.log(name.padEnd(10), title.slice(0, 40).padEnd(40), `${secs.toFixed(0)} s`, `${(mp3.length / 1024).toFixed(0)} KB`);
}
writeFileSync(join(OUT, "CREDITS.txt"), credits.join("\n") + "\n");
writeFileSync(join(OUT, "music.json"), JSON.stringify({ tracks: list }, null, 1));
