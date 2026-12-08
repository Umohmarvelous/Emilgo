// 8 Dec 2026 (D3, the owner: "Remove the announcer, I was thinking of getting some already recorded sound to use in
// certain point of the match just to direct the player and help them win the game"): recorded call-outs in place of
// the phone's speech voice. Kenney's Voiceover Pack (CC0, kenney.nl/assets/voiceover-pack; its male voice), from a
// public copy of the pack on GitHub (kenney.nl refuses scripted downloads), each mapped to the game's line ids
// (src/audio/voice.ts LineId), evened in loudness, folded to mono and encoded MP3 into assets-site/voice/ with
// index.json (the ids the site has) and CREDITS.txt.
//
//   node tools/audio/kenney-voice.mjs
//
// Lines with no fitting clip stay silent (their words show in the feed, as before).

import { OggVorbisDecoder } from "@wasm-audio-decoders/ogg-vorbis";
import { Mp3Encoder } from "@breezystack/lamejs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const IN = join(here, "in/kenney-voice");
const OUT = join(here, "../../assets-site/voice");
mkdirSync(IN, { recursive: true });
mkdirSync(OUT, { recursive: true });

const SRC = "https://raw.githubusercontent.com/pigdevstudio/assets/master/sandbox/audio/voiceover_male/";

/** The game's line → Kenney's clip. */
const MAP = {
  start_treasure: "war_go_go_go",
  start_flag: "war_go_go_go",
  start_hold: "war_go_go_go",
  start_deliver: "war_go_go_go",
  start_rally: "war_go_go_go",
  start_royale: "war_go_go_go",
  start_generic: "war_go_go_go",
  zone_closing: "hurry_up",
  zone_outside: "war_look_out",
  zone_final: "final_round",
  time_two: "hurry_up",
  time_thirty: "hurry_up",
  tre_found: "objective_achieved",
  tre_all: "objective_achieved",
  tre_upload: "hold",
  tre_enemy_upload: "war_look_out",
  tre_exposed: "war_look_out",
  flag_taken: "objective_achieved",
  flag_enemy: "war_look_out",
  airdrop: "war_call_for_backup",
  you_down: "mission_failed",
  enemy_down: "war_target_destroyed",
  mate_down: "war_medic",
  tre_carrier: "war_target_engaged",
  victory: "you_win",
  defeat: "you_lose",
  // the Terminal Run (Play Solo)
  run_gate: "war_look_out",
  run_check: "objective_achieved",
  run_heat: "hurry_up",
  run_done: "mission_completed",
};

async function fetchTo(url, file) {
  if (existsSync(file)) return readFileSync(file);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const b = Buffer.from(await r.arrayBuffer());
  writeFileSync(file, b);
  return b;
}

function encode(mono, rate) {
  // Trim near-silence at the ends, peak to −1 dBFS.
  let s = 0;
  let e = mono.length - 1;
  while (s < e && Math.abs(mono[s]) < 0.004) s++;
  while (e > s && Math.abs(mono[e]) < 0.004) e--;
  const x = mono.slice(Math.max(0, s - 200), Math.min(mono.length, e + 400));
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const k = 0.89 / (peak || 1);
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * k * 32767)));
  const enc = new Mp3Encoder(1, rate, 64);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152 * 32) {
    const m = enc.encodeBuffer(pcm.subarray(i, i + 1152 * 32));
    if (m.length) parts.push(Buffer.from(m));
  }
  const f = enc.flush();
  if (f.length) parts.push(Buffer.from(f));
  return Buffer.concat(parts);
}

const decoded = new Map();
const ids = [];
for (const [id, clip] of Object.entries(MAP)) {
  if (!decoded.has(clip)) {
    const buf = await fetchTo(`${SRC}${clip}.ogg`, join(IN, `${clip}.ogg`));
    const dec = new OggVorbisDecoder();
    await dec.ready;
    const out = await dec.decodeFile(new Uint8Array(buf));
    dec.free();
    const ch = out.channelData;
    const mono = new Float32Array(ch[0].length);
    for (let i = 0; i < mono.length; i++) mono[i] = ch.length > 1 ? (ch[0][i] + ch[1][i]) / 2 : ch[0][i];
    decoded.set(clip, encode(mono, out.sampleRate));
  }
  writeFileSync(join(OUT, `${id}.mp3`), decoded.get(clip));
  ids.push(id);
  console.log(id.padEnd(18), clip);
}
writeFileSync(join(OUT, "index.json"), JSON.stringify(ids));
writeFileSync(
  join(OUT, "CREDITS.txt"),
  "LOOTLINE: the call-outs. Kenney's Voiceover Pack (male voice) by Kenney (kenney.nl), CC0 (public domain): no credit is required, it is listed for the record. https://kenney.nl/assets/voiceover-pack\n",
);
console.log(`${ids.length} lines → ${OUT}`);
