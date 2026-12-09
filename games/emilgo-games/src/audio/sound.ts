// Every sound in the game is synthesised: no audio files to download, so the
// game loads fast on mobile data and the whole soundtrack costs ~0 KB.
//
// Lagos Life review checklist §04: "sound starts only after the player's first
// tap" and stops on pause. So: no AudioContext exists until unlock() is called
// from a tap, and suspend()/resume() follow the world's onPause/onResume.
//
// Ball Haunt's songs (songs.ts), sung from the sky, play at their own fixed
// tempo and loop. They carry NO information about when the eye will open: the
// referee cuts them at a random moment, and the cut is instant — a short fade,
// no final note, no flourish.
// Notes are scheduled a little ahead of time (a look-ahead window), so a cut
// silences only what was already queued.

import { loadSamples, sampleBuffer } from "./samples";
import type { Surface } from "../maps/registry";
import { RADIO_TRACK, type RadioId } from "./radio";
import type { GunKind } from "../config";
import { Music } from "./music";
import { Ambience } from "./ambience";
import { Voice as Announcer } from "./voice";
import type { Hit, Song, SungNote, VoiceKind } from "./songs";

type Ctx = AudioContext;

const LOOKAHEAD_S = 0.25;
/**
 * Most one-shot voices at once (SPEC-V3 audio pooling). A budget phone's audio
 * thread chokes long before the ear can tell 30 sounds apart; past this,
 * the least important (footsteps first) are simply not started.
 */
const VOICE_CAP = 32;

/** v11 (row 16): the 25 cinematic sounds (Sound.cine). */
export const CINE = [
  "braam", "riser", "final-circle", "hit", "kill-head", "multi", "streak", "first-blood", "armor-break", "down",
  "triumph", "doom", "air", "touchdown", "portal-in", "portal-out", "reveal", "last-two", "low-hp", "ads", "swap",
  "slide", "airdrop", "ui-whoosh", "results",
] as const;
export type Cine = (typeof CINE)[number];

const TICK_MS = 50;

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Two formants per vowel, roughly: enough to make an oscillator "sing" a vowel. */
const VOWEL: Record<string, [number, number]> = {
  a: [800, 1200],
  e: [450, 2100],
  i: [320, 2500],
  o: [480, 900],
  u: [360, 800],
};

function vowelOf(text: string): [number, number] {
  const m = text.toLowerCase().match(/[aeiou]/g);
  return VOWEL[m ? m[m.length - 1] : "a"];
}

interface Playing {
  song: Song;
  /** Context time the song's beat 0 corresponds to. */
  origin: number;
  /** Everything before this context time is already scheduled. */
  until: number;
  timer: number;
}

interface Voice {
  wave: OscillatorType;
  transpose: number;
  gain: number;
  attack: number;
  formant: number;
  vibrato: number;
  vibratoHz: number;
  unison: number;
  spread: number;
}

const VOICES: Record<VoiceKind, Voice> = {
  // A child-like doll: high, thin, slightly too steady — then a slow wobble.
  doll: { wave: "triangle", transpose: 0, gain: 0.5, attack: 0.03, formant: 1.18, vibrato: 0.006, vibratoHz: 4.2, unison: 1, spread: 0 },
  // A caller: a fuller, lower voice.
  lead: { wave: "sawtooth", transpose: -12, gain: 0.32, attack: 0.02, formant: 1, vibrato: 0.012, vibratoHz: 5.5, unison: 1, spread: 0 },
  // The street answering: three voices, a little out of tune with each other.
  crowd: { wave: "sawtooth", transpose: -12, gain: 0.22, attack: 0.03, formant: 0.95, vibrato: 0.01, vibratoHz: 5, unison: 3, spread: 14 },
};

/** v9: the layers' fixed balance under the player's sliders (music was 0.55: "way too loud"). */
const MUSIC_BUS = 0.32;
const VOICE_BUS = 1.15;
const AMBIENCE_BUS = 0.22;

export class Sound {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  /** Sound effects (everything but the songs and the warning hum). */
  private sfx: GainNode | null = null;
  /** v9: the announcer's own bus (clear, never muffled) and the ambience bed's (far under everything). */
  private voiceBus: GainNode | null = null;
  private ambience: GainNode | null = null;
  private bed: Ambience | null = null;
  /** v7: the world's sound through a low-pass (near death, muffled); the body's own sounds skip it (`body`). */
  private muffleF: BiquadFilterNode | null = null;
  private body: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private songNodes: AudioScheduledSourceNode[] = [];
  private songBus: GainNode | null = null;
  private playing: Playing | null = null;
  /** Volumes 0…1 (SPEC-V2 §7.2, §7.5 #12–13): master, music, effects (0 when switched off). */
  private levels = { master: 0.9, music: 1, sfx: 1 };
  private hidden = false;
  private farZapAt = -1;

  get unlocked(): boolean {
    return !!this.ctx;
  }

  /** The engine's context and buses (v4: the world's emitters and the music states plug in here), or null before the first tap. */
  get graph(): { ctx: Ctx; sfx: GainNode; music: GainNode; voice: GainNode; ambience: GainNode } | null {
    return this.ctx && this.sfx && this.music && this.voiceBus && this.ambience
      ? { ctx: this.ctx, sfx: this.sfx, music: this.music, voice: this.voiceBus, ambience: this.ambience }
      : null;
  }

  /**
   * Build the audio engine ahead of time, SILENT. Browsers create a context made
   * before any tap in the "suspended" state: nothing can play until unlock()
   * resumes it from a tap. Doing this while the lobby sits idle moves the cost
   * of starting audio (half a second on some phones) away from the first tap.
   */
  prepare(): void {
    if (this.ctx) return;
    const ctx = this.create();
    // Some browsers start it "running" anyway; we hold it until the first tap.
    if (ctx && ctx.state === "running" && !this.tapped) void ctx.suspend();
  }

  private tapped = false;

  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    this.tapped = true;
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !this.hidden) void this.ctx.resume();
      return;
    }
    const ctx = this.create();
    if (ctx && ctx.state === "suspended" && !this.hidden) void ctx.resume();
  }

  private create(): Ctx | null {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    let ctx: Ctx;
    try {
      ctx = new AC({ latencyHint: "interactive" });
    } catch {
      return null;
    }
    this.ctx = ctx;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.levels.master;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    // v4: the sample layer, from the asset CDN if there is one.
    loadSamples(this.ctx);
    this.muffleF = this.ctx.createBiquadFilter();
    this.muffleF.type = "lowpass";
    this.muffleF.frequency.value = 20000;
    this.muffleF.Q.value = 0.7;
    this.muffleF.connect(this.master);
    // v9 (the owner: "no audio muddiness ... every sound in its own frequency pocket ... NO DUCKING"): each layer
    // has its own EQ and compression, set once; the layers never turn each other down.
    //   music     no sub rumble (HP 45 Hz), carved where the voice and the guns speak (−4.5 dB at 2.8 kHz,
    //             −2 dB at 300 Hz), glued by a slow, gentle compressor; quieter than before (MUSIC_BUS)
    //   effects   HP 30 Hz (the room for the music's bass is above it)
    //   voice     HP 130 Hz, +3.5 dB presence at 3.2 kHz, levelled by its own compressor, past the muffle
    //   ambience  a narrow band (180 Hz – 6.5 kHz), far below the rest
    const c = this.ctx;
    const biquad = (type: BiquadFilterType, f: number, gain = 0, q = 0.7) => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.gain.value = gain;
      b.Q.value = q;
      return b;
    };
    const squeeze = (threshold: number, ratio: number, attack: number, release: number, knee = 8) => {
      const k = c.createDynamicsCompressor();
      k.threshold.value = threshold;
      k.ratio.value = ratio;
      k.attack.value = attack;
      k.release.value = release;
      k.knee.value = knee;
      return k;
    };
    this.music = c.createGain();
    this.music.gain.value = MUSIC_BUS * this.levels.music;
    this.music
      .connect(biquad("highpass", 45))
      .connect(biquad("peaking", 300, -2, 0.8))
      .connect(biquad("peaking", 2800, -4.5, 1.1))
      .connect(squeeze(-22, 2.5, 0.03, 0.35))
      .connect(this.muffleF);
    this.sfx = c.createGain();
    this.sfx.gain.value = this.levels.sfx;
    this.sfx.connect(biquad("highpass", 30)).connect(this.muffleF);
    this.voiceBus = c.createGain();
    this.voiceBus.gain.value = VOICE_BUS * this.levels.sfx;
    this.voiceBus
      .connect(biquad("highpass", 130))
      .connect(biquad("peaking", 3200, 3.5, 1))
      .connect(squeeze(-20, 3.5, 0.005, 0.18, 6))
      .connect(this.master);
    this.ambience = c.createGain();
    this.ambience.gain.value = AMBIENCE_BUS * this.levels.sfx;
    this.ambience.connect(biquad("highpass", 180)).connect(biquad("lowpass", 6500)).connect(this.muffleF);
    // v9: the wind, the leaves and the far-off world, always on (ambience.ts).
    this.bed = new Ambience(c, this.ambience);
    this.bed.start();
    this.body = this.ctx.createGain();
    this.body.gain.value = this.levels.sfx;
    this.body.connect(this.master);

    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  /**
   * Master, music and effects volumes, 0…1. Music off (0) still leaves the
   * warning hum: it is a rule of the game, so only the master volume turns it down.
   */
  setLevels(master: number, music: number, sfx: number): void {
    this.levels = { master: 0.9 * clamp01(master), music: clamp01(music), sfx: clamp01(sfx) };
    if (!this.ctx || !this.master || !this.music || !this.sfx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.hushed ? 0 : this.levels.master, t, 0.02);
    this.music.gain.setTargetAtTime(MUSIC_BUS * this.levels.music, t, 0.02);
    this.sfx.gain.setTargetAtTime(this.levels.sfx, t, 0.02);
    this.voiceBus?.gain.setTargetAtTime(VOICE_BUS * this.levels.sfx, t, 0.02);
    this.ambience?.gain.setTargetAtTime(AMBIENCE_BUS * this.levels.sfx, t, 0.02);
    this.body?.gain.setTargetAtTime(this.levels.sfx, t, 0.02);
  }

  private hushed = false;

  /** v5: nothing would be heard (paused, hidden, master at 0): the announcer stays quiet too. */
  get muted(): boolean {
    return this.hushed || this.hidden || this.levels.master <= 0;
  }

  /** How loud a kind of sound plays now (master × its own), 0…1: the announcer's speech volume follows the effects'. */
  levelOf(kind: "sfx" | "music"): number {
    return (this.levels.master / 0.9) * this.levels[kind];
  }

  /**
   * Paused online (SPEC-V3: nothing plays during pause): the round goes on
   * underneath, so the clock can't stop — the whole mix fades out instead,
   * and back in on resume.
   */
  hush(on: boolean): void {
    this.hushed = on;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0 : this.levels.master, this.ctx.currentTime, 0.03);
  }

  /** The world paused us (background, pay sheet): everything stops. */
  suspend(): void {
    this.hidden = true;
    if (this.ctx && this.ctx.state === "running") void this.ctx.suspend();
  }

  resume(): void {
    this.hidden = false;
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume();
  }

  // ── Building blocks ────────────────────────────────────────────────────────

  /** One-shot voices playing now (tones and noise bursts). */
  private voices = 0;
  private readonly voiceEnded = (): void => {
    this.voices = Math.max(0, this.voices - 1);
  };

  /** True when this many voices or more are already playing: skip a sound that can be spared. */
  private busy(limit: number = VOICE_CAP): boolean {
    return this.voices >= limit;
  }

  private tone(
    freq: number,
    at: number,
    dur: number,
    opts: { type?: OscillatorType; gain?: number; to?: number; bus?: AudioNode; attack?: number; track?: boolean } = {},
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(freq, at);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), at + dur);
    const peak = opts.gain ?? 0.3;
    const atk = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(opts.bus ?? this.sfx ?? this.master);
    this.voices++;
    // v9: a finished one-shot lets go of its bus at once (no node chain kept alive by the graph).
    osc.onended = () => {
      this.voiceEnded();
      g.disconnect();
    };
    osc.start(at);
    osc.stop(at + dur + 0.02);
    if (opts.track) this.songNodes.push(osc);
  }

  private noise(at: number, dur: number, opts: { gain?: number; freq?: number; type?: BiquadFilterType; bus?: AudioNode; track?: boolean } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? "highpass";
    f.frequency.value = opts.freq ?? 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.3, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(opts.bus ?? this.sfx ?? this.master);
    this.voices++;
    src.onended = () => {
      this.voiceEnded();
      g.disconnect();
    };
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.02);
    if (opts.track) this.songNodes.push(src);
  }

  // ── The song ───────────────────────────────────────────────────────────────

  /**
   * Start (or resume) Ball Haunt's `song` from `fromBeat`. Loops until
   * stopSong(). It comes from the sky (`skySend`). (The songs live in Ball
   * Haunt's chunk, modes/rlgl.ts: the caller hands one over.)
   */
  playSong(song: Song, fromBeat: number): void {
    // Ball Haunt's song from the sky has the music bus to itself.
    this.score.play(null);
    this.playLoop(song, fromBeat);
    if (this.songBus) this.skySend(this.songBus);
  }

  /** The song's open-air echo, its return level (zero between songs, so a cut stays a cut). */
  private sky: { in: AudioNode; wet: GainNode } | null = null;

  /**
   * Ball Haunt's song comes from the sky (SPEC-V3 Phase 11): the voice dry,
   * plus a wide, high echo off the open air (a made-up hall: two seconds of
   * noise dying away, a little late, its lows taken out). Built on first use.
   */
  private skySend(bus: GainNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    if (!this.sky) {
      const rate = ctx.sampleRate;
      const len = Math.round(rate * 1.8);
      const ir = ctx.createBuffer(2, len, rate);
      let seed = 0x5eed;
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const t = i / rate;
          d[i] = ((seed / 4294967296) * 2 - 1) * Math.exp(-t * 2.6) * Math.min(1, t / 0.05);
        }
      }
      const pre = ctx.createDelay(0.25);
      pre.delayTime.value = 0.08;
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 380;
      const wet = ctx.createGain();
      wet.gain.value = 0;
      pre.connect(conv).connect(hp).connect(wet).connect(this.music);
      this.sky = { in: pre, wet };
    }
    const g = this.sky.wet.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(0.5, ctx.currentTime, 0.05);
    bus.connect(this.sky.in);
  }

  /**
   * The car radio (vehicles): a station, or off. v4 rework: the stations play
   * the downloaded CC0 tracks (music.ts), not loops made in code.
   */
  carRadio(id: RadioId | null): void {
    if (this.radioOn === id) return;
    this.radioOn = id;
    this.score.play(id ? RADIO_TRACK[id] : null);
  }

  /** The score: the downloaded tracks (v4 rework R8). */
  readonly score = new Music(this);
  /** v5 (3.6): the announcer. */
  readonly voice = new Announcer(this, this.score);

  private radioOn: RadioId | null = null;
  get radioPlaying(): boolean {
    return this.radioOn !== null;
  }

  private playLoop(song: Song, fromBeat: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    this.stopSong();
    // Each song gets its own bus, so a cut can fade it in 25 ms without a click.
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.music);
    this.songBus = bus;
    const start = ctx.currentTime + 0.03;
    const p: Playing = {
      song,
      origin: start - (fromBeat * 60) / song.bpm,
      until: start,
      timer: 0,
    };
    this.playing = p;
    this.schedule(p);
    p.timer = window.setInterval(() => this.schedule(p), TICK_MS);
  }

  /** Cut the song NOW. Silence is the point: no last note, no tail. */
  stopSong(): void {
    const ctx = this.ctx;
    if (this.playing) {
      clearInterval(this.playing.timer);
      this.playing = null;
    }
    if (ctx && this.songBus) {
      const bus = this.songBus;
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.008);
      setTimeout(() => bus.disconnect(), 200);
    }
    // The sky's echo goes with it: no tail to blur the cut.
    if (ctx && this.sky) {
      this.sky.wet.gain.cancelScheduledValues(ctx.currentTime);
      this.sky.wet.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
    }
    this.songBus = null;
    for (const n of this.songNodes) {
      try {
        n.stop(ctx ? ctx.currentTime + 0.08 : 0);
      } catch {
        /* already stopped */
      }
    }
    this.songNodes = [];
  }

  /** Queue every note and hit that starts inside the look-ahead window. */
  private schedule(p: Playing): void {
    const ctx = this.ctx;
    if (!ctx || this.playing !== p || !this.songBus) return;
    // While suspended (app in background) the clock stands still: nothing to do.
    const end = ctx.currentTime + LOOKAHEAD_S;
    if (end <= p.until) return;
    const spb = 60 / p.song.bpm;
    const loopS = p.song.length * spb;
    const from = (p.until - p.origin) / spb;
    const to = (end - p.origin) / spb;
    const firstLoop = Math.floor(from / p.song.length);
    const lastLoop = Math.floor(to / p.song.length);
    for (let loop = firstLoop; loop <= lastLoop; loop++) {
      const base = p.origin + loop * loopS;
      for (const n of p.song.notes) {
        const at = base + n.t * spb;
        if (at >= p.until && at < end) this.sing(n, at, n.d * spb);
      }
      for (const h of p.song.hits) {
        const at = base + h.t * spb;
        if (at >= p.until && at < end) this.hit(h, at, spb);
      }
    }
    p.until = end;
    // Forget nodes that have finished, so the list doesn't grow for a long song.
    if (this.songNodes.length > 400) this.songNodes = this.songNodes.slice(-200);
  }

  /** A sung syllable: an oscillator through two vowel formants, with vibrato. */
  private sing(n: SungNote, at: number, dur: number): void {
    const ctx = this.ctx!;
    const bus = this.songBus!;
    const voice = VOICES[n.voice];
    const f0 = hz(n.midi + voice.transpose);
    const [f1, f2] = vowelOf(n.text);
    const len = Math.max(0.12, dur * 0.95);

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, at);
    out.gain.exponentialRampToValueAtTime(voice.gain, at + voice.attack);
    out.gain.setValueAtTime(voice.gain, at + Math.max(voice.attack, len - 0.08));
    out.gain.exponentialRampToValueAtTime(0.0001, at + len);
    out.connect(bus);

    const fA = ctx.createBiquadFilter();
    fA.type = "bandpass";
    fA.frequency.value = f1 * voice.formant;
    fA.Q.value = 6;
    const fB = ctx.createBiquadFilter();
    fB.type = "bandpass";
    fB.frequency.value = f2 * voice.formant;
    fB.Q.value = 8;
    fA.connect(out);
    fB.connect(out);

    const vib = ctx.createOscillator();
    const vibDepth = ctx.createGain();
    vib.frequency.value = voice.vibratoHz;
    vibDepth.gain.value = f0 * voice.vibrato;
    vib.connect(vibDepth);

    for (let k = 0; k < voice.unison; k++) {
      const osc = ctx.createOscillator();
      osc.type = voice.wave;
      osc.frequency.setValueAtTime(f0, at);
      osc.detune.value = (k - (voice.unison - 1) / 2) * voice.spread;
      vibDepth.connect(osc.frequency);
      osc.connect(fA);
      osc.connect(fB);
      osc.start(at);
      osc.stop(at + len + 0.05);
      this.songNodes.push(osc);
    }
    vib.start(at);
    vib.stop(at + len + 0.05);
    this.songNodes.push(vib);

    // The doll's breath: a whisper of noise on top, which is what makes it eerie.
    if (n.voice === "doll") this.noise(at, Math.min(0.12, len), { gain: 0.02, freq: 3000, bus, track: true });
  }

  private hit(h: Hit, at: number, spb: number): void {
    const bus = this.songBus!;
    const o = { bus, track: true };
    switch (h.kind) {
      case "box": {
        // Music box: a pure tine and a glassy partial, ringing off quickly.
        const f = hz(h.midi ?? 72);
        this.tone(f, at, 0.9, { type: "sine", gain: 0.13, ...o });
        this.tone(f * 4.07, at, 0.18, { type: "sine", gain: 0.025, ...o });
        break;
      }
      case "thump":
        this.tone(58, at, 0.18, { type: "sine", gain: 0.22, to: 42, ...o });
        break;
      case "pluck": {
        // Gayageum: a bright pluck that bends slightly flat as it rings.
        const f = hz(h.midi ?? 62);
        this.tone(f * 1.01, at, 0.55, { type: "triangle", gain: 0.12, to: f * 0.995, ...o });
        this.tone(f * 2, at, 0.12, { type: "sawtooth", gain: 0.025, ...o });
        break;
      }
      case "janggu-low":
        this.tone(95, at, 0.28, { type: "sine", gain: 0.3, to: 70, ...o });
        break;
      case "janggu-high":
        this.noise(at, 0.07, { gain: 0.16, freq: 1800, ...o });
        this.tone(340, at, 0.06, { type: "triangle", gain: 0.08, ...o });
        break;
      case "bell-high":
      case "bell-low": {
        // Agogo: two inharmonic partials, metal not wood.
        const f = h.kind === "bell-high" ? 1180 : 880;
        this.tone(f, at, 0.16, { type: "square", gain: 0.035, ...o });
        this.tone(f * 2.76, at, 0.08, { type: "sine", gain: 0.03, ...o });
        break;
      }
      case "shaker":
        this.noise(at, 0.05, { gain: 0.05, freq: 6500, ...o });
        break;
      case "kick":
        this.tone(110, at, 0.16, { type: "sine", gain: 0.28, to: 45, ...o });
        break;
      case "talk": {
        // Talking drum: the pitch bends as the player squeezes the strings.
        const f = hz(h.midi ?? 50);
        this.tone(f * 1.25, at, Math.min(0.4, spb * 0.9), { type: "sine", gain: 0.34, to: f * 0.8, ...o });
        break;
      }
    }
  }

  // ── Cues ───────────────────────────────────────────────────────────────────

  private get now(): number {
    return this.ctx ? this.ctx.currentTime + 0.01 : 0;
  }

  /**
   * The warning hum (SPEC-V2 §2.2): a closed-mouth "mmm" under the song for
   * `dur` seconds, swelling and wavering. It sounds the same whether the song
   * cuts after it or not — the fake hums are the game. It goes on the effects bus,
   * not the music one: switching the music off never mutes the warning.
   */
  hum(dur: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = this.now;
    const end = t + dur;
    const out = ctx.createGain();
    // (Times clamp to the hum's own span, however short it is.)
    const at = (x: number) => Math.min(end, Math.max(t, x));
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.32, at(t + 0.9));
    out.gain.setValueAtTime(0.32, at(end - 0.5));
    out.gain.linearRampToValueAtTime(0.38, at(end - 0.12));
    out.gain.exponentialRampToValueAtTime(0.0001, end);
    // A nasal "m": a low pass with a soft resonance.
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 620;
    lp.Q.value = 4;
    lp.connect(out).connect(this.master);
    // Wavering pitch: the voice of someone humming to themselves.
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 4.6;
    depth.gain.value = 2.2;
    lfo.connect(depth);
    const nodes: OscillatorNode[] = [lfo];
    for (const [f, type, g] of [[147, "triangle", 0.8], [73.5, "sine", 0.6], [148.2, "sawtooth", 0.12]] as const) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      // A slow lean down in the last second, like a breath running out.
      o.frequency.setValueAtTime(f, at(end - 1));
      o.frequency.linearRampToValueAtTime(f * 0.97, end);
      depth.connect(o.frequency);
      og.gain.value = g;
      o.connect(og).connect(lp);
      nodes.push(o);
    }
    for (const n of nodes) {
      n.start(t);
      n.stop(end + 0.05);
    }
  }

  /** The song cuts and the eye opens: a falling talking-drum glide. */
  turn(): void {
    const t = this.now;
    this.tone(260, t, 0.42, { type: "sine", gain: 0.34, to: 120 });
    this.noise(t, 0.05, { gain: 0.12, freq: 2500 });
  }

  /** Detection is live: a low pulse so you FEEL the stare. */
  watch(): void {
    const t = this.now;
    this.tone(55, t, 0.6, { type: "sine", gain: 0.35, attack: 0.03 });
  }

  /** The eye closes again: a soft rising note — breathe out. */
  release(): void {
    const t = this.now;
    this.tone(330, t, 0.25, { type: "triangle", gain: 0.12, to: 440 });
  }

  /** The shot: the laser's zap (the crack and the drum are their own cues). */
  catch(near: boolean): void {
    const t = this.now;
    // Several caught in one step far away: one zap stands for them all (each costs audio nodes).
    if (!near && t - this.farZapAt < 0.08) return;
    if (!near) this.farZapAt = t;
    this.noise(t, 0.1, { gain: near ? 0.3 : 0.16, freq: 2600 });
    this.tone(1200, t + 0.02, 0.28, { type: "sawtooth", gain: near ? 0.12 : 0.06, to: 140 });
  }

  /**
   * Her head snaps round to the offender (SPEC-V2 §2.6 step 1): a hard CRACK,
   * like a wooden neck twisted too far — a sharp split, a knock, a creak.
   */
  crack(near: boolean): void {
    const t = this.now;
    const g = near ? 1 : 0.55;
    this.noise(t, 0.05, { gain: 0.7 * g, freq: 3200, type: "highpass" });
    this.noise(t + 0.004, 0.09, { gain: 0.4 * g, freq: 900, type: "bandpass" });
    this.tone(180, t, 0.07, { type: "square", gain: 0.22 * g, to: 90 });
    this.tone(620, t + 0.05, 0.16, { type: "sawtooth", gain: 0.035 * g, to: 410 });
  }

  /**
   * The eye in the sky has caught someone (SPEC-V3 Phase 11; the doll's neck
   * crack before): a clap of thunder overhead, a split and a rolling rumble.
   */
  eyeFlash(near: boolean): void {
    const t = this.now;
    const g = near ? 1 : 0.6;
    this.noise(t, 0.06, { gain: 0.5 * g, freq: 4200, type: "highpass" });
    this.noise(t + 0.02, 1.4, { gain: 0.24 * g, freq: 240, type: "lowpass" });
    this.tone(70, t + 0.03, 1.1, { type: "sine", gain: 0.3 * g, to: 38 });
  }

  /** v10 (row 15): far thunder (the night's storm, `dist` metres off): a soft crack nearer, then a long low roll. */
  thunder(dist: number): void {
    const t = this.now;
    const g = Math.max(0.25, Math.min(1, 600 / dist));
    if (dist < 650) this.noise(t, 0.12, { gain: 0.08 * g, freq: 1800, type: "bandpass" });
    this.noise(t + 0.05, 3.2, { gain: 0.2 * g, freq: 160, type: "lowpass" });
    this.tone(52, t + 0.1, 2.6, { type: "sine", gain: 0.16 * g, to: 34 });
    this.noise(t + 0.9, 2.2, { gain: 0.1 * g, freq: 110, type: "lowpass" });
  }

  /** A low, ominous drum after a catch (step 6): a deep hit and its softer echo. */
  drum(near: boolean): void {
    const t = this.now + 0.12;
    const g = near ? 1 : 0.6;
    for (const [at, gain] of [[0, 0.8], [0.42, 0.45]] as const) {
      this.tone(64, t + at, 1.6, { type: "sine", gain: gain * g, to: 36, attack: 0.008 });
      this.tone(128, t + at, 0.25, { type: "triangle", gain: gain * 0.25 * g, to: 70 });
      this.noise(t + at, 0.5, { gain: gain * 0.2 * g, freq: 180, type: "lowpass" });
    }
  }

  private tension: { stop: (at: number) => void } | null = null;

  /**
   * Two runners left (SPEC-V2 §2.8): the music builds — a low drone that
   * swells under a heartbeat that quickens, for `dur` seconds, then a quiet
   * pulse that carries on until stopTension().
   */
  finalTwo(dur: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    this.stopTension();
    const t = this.now;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.9, t + dur * 0.85);
    bus.gain.setTargetAtTime(0.35, t + dur, 0.6);
    bus.connect(this.music);
    const nodes: OscillatorNode[] = [];
    for (const [f, type, g] of [[55, "sawtooth", 0.08], [55.4, "sawtooth", 0.08], [82.4, "triangle", 0.12], [110, "sine", 0.1]] as const) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      // Rising a semitone over the build: the strain.
      o.frequency.linearRampToValueAtTime(f * 1.06, t + dur);
      og.gain.value = g;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(300, t);
      lp.frequency.exponentialRampToValueAtTime(1400, t + dur);
      o.connect(lp).connect(og).connect(bus);
      o.start(t);
      nodes.push(o);
    }
    // The heartbeat: lub-dub, faster and faster through the build.
    let at = t;
    let gap = 0.75;
    while (at < t + dur) {
      this.tone(58, at, 0.2, { type: "sine", gain: 0.5, to: 40, bus });
      this.tone(52, at + 0.16, 0.18, { type: "sine", gain: 0.32, to: 38, bus });
      at += gap;
      gap = Math.max(0.36, gap * 0.82);
    }
    // Afterwards a slower pulse, every 0.8 s, until the round is over.
    let pulse = 0;
    const begin = window.setTimeout(() => {
      pulse = window.setInterval(() => {
        // Paused (the clock stands still): don't pile beats up for the resume.
        if (ctx.state !== "running") return;
        const n = this.now;
        this.tone(58, n, 0.2, { type: "sine", gain: 0.3, to: 40, bus });
        this.tone(52, n + 0.16, 0.18, { type: "sine", gain: 0.2, to: 38, bus });
      }, 800);
    }, dur * 1000);
    this.tension = {
      stop: (when: number) => {
        clearTimeout(begin);
        clearInterval(pulse);
        bus.gain.cancelScheduledValues(when);
        bus.gain.setTargetAtTime(0, when, 0.15);
        for (const o of nodes) o.stop(when + 0.8);
        setTimeout(() => bus.disconnect(), 1200);
      },
    };
  }

  /** The tension bed stops (the round is over, or you left). */
  stopTension(): void {
    if (!this.tension || !this.ctx) return;
    this.tension.stop(this.ctx.currentTime);
    this.tension = null;
  }



  /**
   * The countdown, one per number (SPEC-V3: real countdown sounds, no bass
   * drops): a clean timer beep with a click, like a stopwatch's. The last
   * number (1) is higher and held a little longer: the go.
   */
  countTick(last: boolean): void {
    const t = this.now;
    this.noise(t, 0.012, { gain: 0.12, freq: 3200, type: "highpass" });
    this.tone(last ? 1320 : 880, t, last ? 0.42 : 0.16, { type: "sine", gain: last ? 0.3 : 0.24, attack: 0.003 });
    this.tone(last ? 2640 : 1760, t, last ? 0.2 : 0.08, { type: "sine", gain: 0.05, attack: 0.003 });
  }

  /**
   * Your footstep, by what it lands on (SPEC-V3): sand a soft hiss, concrete a
   * short hard tap, grass a brushed rustle, a car roof a hollow metal knock,
   * a puddle a wet slap, planks a hollow knock. `pace` 0 walk … 1 sprint: harder and brighter.
   * Steps are the first sounds dropped when too many are playing.
   */
  step(surface: Surface = "concrete", pace = 0.5, bus?: AudioNode): void {
    // (v6 max: swimming: no footsteps; the strokes are heard instead: stroke().)
    if (this.busy(VOICE_CAP - 6) || (surface as string) === "water") return;
    const t = this.now;
    const k = 0.75 + 0.5 * pace;
    const v = 0.92 + Math.random() * 0.16; // no two steps alike
    // v8 (B10): recorded boots (six takes a surface, never the same twice running), harder and a touch brighter at
    // a run; the synthesised layer only gives a car roof, planks or a puddle their own ring.
    const soft = surface === "sand" || surface === "grass";
    if (this.sample(this.take(soft ? "step-sand" : "step-stone", 6), (soft ? 0.3 : 0.26) * k, (0.94 + Math.random() * 0.1) * (1 + 0.05 * pace), { bus, lp: surface === "grass" ? 2600 : 0 })) {
      if (surface === "metal") this.tone(320 * v, t, 0.1, { type: "triangle", gain: 0.04 * k, to: 260, bus });
      else if (surface === "wood") this.tone(210 * v, t, 0.06, { type: "triangle", gain: 0.035 * k, to: 150, bus });
      else if (surface === "puddle") this.noise(t, 0.08 * v, { gain: 0.05 * k, freq: 1500 * v, type: "bandpass", bus });
      return;
    }
    switch (surface) {
      case "sand":
        this.noise(t, 0.07 * v, { gain: 0.045 * k, freq: 2400 * v, type: "bandpass", bus });
        this.noise(t, 0.04, { gain: 0.03 * k, freq: 500, type: "lowpass", bus });
        break;
      case "grass":
        this.noise(t, 0.09 * v, { gain: 0.04 * k, freq: 3800 * v, type: "highpass", bus });
        this.noise(t + 0.01, 0.05, { gain: 0.028 * k, freq: 700, type: "lowpass", bus });
        break;
      case "metal":
        this.tone(320 * v, t, 0.12, { type: "triangle", gain: 0.07 * k, to: 260, bus });
        this.tone(1240 * v, t, 0.06, { type: "sine", gain: 0.025 * k, bus });
        this.noise(t, 0.02, { gain: 0.04 * k, freq: 1800, type: "bandpass", bus });
        break;
      case "wood":
        this.tone(210 * v, t, 0.07, { type: "triangle", gain: 0.06 * k, to: 150, bus });
        this.noise(t, 0.03, { gain: 0.035 * k, freq: 900 * v, type: "bandpass", bus });
        break;
      case "puddle":
        this.noise(t, 0.08 * v, { gain: 0.06 * k, freq: 1500 * v, type: "bandpass", bus });
        this.tone(900 * v, t + 0.015, 0.05, { type: "sine", gain: 0.02 * k, to: 1400, bus });
        break;
      default:
        this.noise(t, 0.03 * v, { gain: 0.06 * k, freq: 1100 * v, type: "lowpass", bus });
        this.tone(120 * v, t, 0.04, { type: "sine", gain: 0.035 * k, to: 70, bus });
    }
  }

  /**
   * v5: somebody else's footstep, so you can hear who is coming: `near` 1 at your
   * side down to 0 far off, `pan` −1 left … 1 right.
   */
  stepNear(surface: Surface, pace: number, near: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || near <= 0.01 || this.busy(VOICE_CAP - 10)) return;
    const g = ctx.createGain();
    g.gain.value = near * 1.6;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.sfx);
    this.step(surface, pace, g);
    setTimeout(() => {
      g.disconnect();
      p.disconnect();
    }, 400);
  }

  /**
   * Your jump. v7 (the owner: "only one sound effect for when the player is jumping, the one that sound real"):
   * one recorded effort, always the same take at its own pitch (the deepest and most natural of v6's three,
   * CC0, tools/audio/sfx.mjs), nothing layered over it. The synthesised effort stands in until the library has
   * loaded.
   */
  /** F22: a mannequin shattering: a hard plaster crack, chips scattering after it. */
  shatter(near: number): void {
    if (near <= 0.02) return;
    const k = 1 + Math.floor(Math.random() * 3);
    if (this.sample(`impact-concrete-${k}`, 0.5 * near, 1.35 + Math.random() * 0.15)) {
      this.sample(`casing-${1 + Math.floor(Math.random() * 3)}`, 0.22 * near, 0.7, { delay: 0.07 });
      this.sample(`casing-${1 + Math.floor(Math.random() * 3)}`, 0.16 * near, 0.62, { delay: 0.16 });
      return;
    }
    const t = this.now;
    this.noise(t, 0.08, { gain: 0.12 * near, freq: 2600, type: "bandpass" });
    this.tone(180, t, 0.1, { type: "triangle", gain: 0.05 * near, to: 90 });
  }

  jump(): void {
    // F20 (9 Dec 2026, the owner: "Replace the current jump sound with realistic sound"): no voice; what a real jump
    // sounds like: both boots pushing off the ground (two recorded steps a few ms apart, low and heavy), the gear and
    // cloth moving with the body (a low, soft swish).
    const a = 1 + Math.floor(Math.random() * 6);
    const b = 1 + ((a + 2) % 6);
    if (this.sample(`step-sand-${a}`, 0.55, 0.82 + Math.random() * 0.05)) {
      this.sample(`step-sand-${b}`, 0.4, 0.86 + Math.random() * 0.05, { delay: 0.035 });
      this.sample(`swish-${1 + Math.floor(Math.random() * 3)}`, 0.12, 0.62, { delay: 0.05, lp: 2200 });
      return;
    }
    const t = this.now;
    this.tone(310, t, 0.15, { type: "sawtooth", gain: 0.022, to: 235, attack: 0.012 });
    this.tone(620, t, 0.11, { type: "sine", gain: 0.02, to: 470, attack: 0.012 });
    this.noise(t, 0.13, { gain: 0.035, freq: 1300, type: "bandpass" });
  }

  /**
   * v6 max (3.2): a booster taken: the surge as the power rises (1.5 s). Strength: a deep roar climbing under a
   * rush of fire; speed: an electric whine climbing, crackling.
   */
  powerUp(kind: number): void {
    const t = this.now;
    if (kind === 1) {
      this.tone(55, t, 1.5, { type: "sawtooth", gain: 0.09, to: 110, attack: 0.3 });
      this.tone(82, t, 1.5, { type: "sine", gain: 0.12, to: 165, attack: 0.25 });
      this.noise(t, 1.5, { gain: 0.06, freq: 500, type: "lowpass" });
      this.noise(t + 0.6, 0.9, { gain: 0.05, freq: 1800, type: "bandpass" });
    } else {
      this.tone(220, t, 1.5, { type: "square", gain: 0.025, to: 1320, attack: 0.2 });
      this.tone(440, t, 1.5, { type: "sine", gain: 0.04, to: 1760, attack: 0.2 });
      for (let k = 0; k < 10; k++) this.noise(t + 0.15 * k + Math.random() * 0.08, 0.03, { gain: 0.05, freq: 4000 + Math.random() * 3000, type: "bandpass" });
    }
  }

  /** v6 max (3.2): the rise's shockwave: a deep boom and a blast of air (`near` 0…1). */
  powerShock(kind: number, near: number): void {
    const t = this.now;
    if (this.sample("explosion", 0.35 * near, kind === 1 ? 0.7 : 1.1)) {
      this.tone(kind === 1 ? 50 : 90, t, 0.6, { type: "sine", gain: 0.25 * near, to: 30 });
      return;
    }
    this.tone(kind === 1 ? 50 : 90, t, 0.7, { type: "sine", gain: 0.35 * near, to: 28 });
    this.noise(t, 0.6, { gain: 0.2 * near, freq: 700, type: "lowpass" });
    if (kind === 2) this.noise(t, 0.25, { gain: 0.08 * near, freq: 5000, type: "highpass" });
  }

  /** v6 max (3.2): a booster wearing off: the power winding down. */
  powerDown(): void {
    const t = this.now;
    this.tone(330, t, 0.6, { type: "sine", gain: 0.05, to: 90 });
    this.noise(t, 0.4, { gain: 0.02, freq: 900, type: "bandpass" });
  }

  /** v6 max (3.2): a heavy footfall under yours on the Strength Booster: a thud through the ground. */
  heavyStep(pace: number): void {
    const t = this.now;
    this.tone(62, t, 0.16, { type: "sine", gain: 0.14 + 0.06 * pace, to: 38 });
    this.noise(t, 0.05, { gain: 0.05, freq: 300, type: "lowpass" });
  }

  /** v6 max (2.3): the tactical sprint's burst: a rush of air past the ears and a sharp breath in. */
  tacSprint(): void {
    const t = this.now;
    this.noise(t, 0.45, { gain: 0.05, freq: 900, type: "bandpass" });
    this.noise(t + 0.02, 0.18, { gain: 0.025, freq: 2600, type: "bandpass" });
    this.tone(160, t, 0.12, { type: "sine", gain: 0.05, to: 90 });
  }

  /** v6 max: your own swing: a grunt with it, now and then (not every swing: it would grate). */
  effort(): void {
    if (Math.random() < 0.45) this.sample("voice-swing", 0.42, 0.92 + Math.random() * 0.14);
  }

  /** v5: landing: boots on the ground and a breath out. */
  land(hard = 0.5): void {
    const t = this.now;
    // v8 (B10): recorded: boots onto the ground, a heavier fall heavier (and a low thump under it), and the breath
    // out when there's a take of it.
    if (this.sample("land", 0.4 + 0.35 * hard, 0.96 + Math.random() * 0.06 - 0.06 * hard)) {
      this.tone(80, t, 0.14, { type: "sine", gain: 0.08 + 0.1 * hard, to: 48 });
      this.sample("voice-land", 0.4, 0.95 + Math.random() * 0.1);
      return;
    }
    if (this.sample("voice-land", 0.5, 0.95 + Math.random() * 0.1)) return;
    this.tone(95, t, 0.09, { type: "sine", gain: 0.1, to: 60 });
    this.noise(t, 0.05, { gain: 0.07, freq: 900, type: "lowpass" });
    this.noise(t + 0.04, 0.12, { gain: 0.018, freq: 1500, type: "bandpass" });
  }

  /** v6: you're hit: a short pained breath (recorded "voice-hurt" when the library has it). At most one at a time. */
  hurt(heavy: boolean): void {
    const now = this.now;
    if (now < this.hurtUntil) return;
    this.hurtUntil = now + 0.45;
    if (this.sample("voice-hurt", heavy ? 0.65 : 0.45, 0.94 + Math.random() * 0.12)) return;
    this.tone(heavy ? 260 : 300, now, 0.16, { type: "sawtooth", gain: heavy ? 0.03 : 0.02, to: 190, attack: 0.008 });
    this.noise(now, 0.18, { gain: heavy ? 0.05 : 0.035, freq: 1100, type: "bandpass" });
  }
  private hurtUntil = 0;

  /** v6: out of breath after a long sprint: two hard breaths ("voice-breath" when recorded). */
  breath(): void {
    if (this.sample("voice-breath", 0.4)) return;
    const t = this.now;
    for (let i = 0; i < 2; i++) {
      this.noise(t + i * 0.55, 0.32, { gain: 0.03, freq: 1600, type: "bandpass" });
      this.noise(t + i * 0.55 + 0.32, 0.22, { gain: 0.018, freq: 900, type: "bandpass" });
    }
  }

  /** A swing: a whoosh, and if it landed, the hit — a thud (fist), a crack (slap), a shove (push). */
  strike(kind: "fist" | "slap" | "push", landed: boolean): void {
    const t = this.now;
    // v8 (B10): a recorded swish through the air (lower and longer for a shove).
    if (!this.sample(this.take("swish", 3), 0.32, kind === "push" ? 0.7 : 0.9 + Math.random() * 0.15)) this.noise(t, 0.12, { gain: 0.07, freq: 700, type: "bandpass" });
    if (!landed) return;
    const at = t + 0.09;
    if (kind === "fist") {
      this.tone(95, at, 0.16, { type: "sine", gain: 0.42, to: 45 });
      this.noise(at, 0.06, { gain: 0.16, freq: 600, type: "lowpass" });
    } else if (kind === "slap") {
      this.noise(at, 0.07, { gain: 0.3, freq: 2400, type: "highpass" });
      this.tone(320, at, 0.05, { type: "triangle", gain: 0.08 });
    } else {
      this.tone(70, at, 0.22, { type: "sine", gain: 0.3, to: 40 });
      this.noise(at, 0.18, { gain: 0.1, freq: 400, type: "lowpass" });
    }
  }

  // ── Vehicles (Phase 5). `near`: 0 (out of earshot) … 1 (right there). ──

  /** A danfo horn: two reedy tones together, a short double blast. */
  horn(near: number): void {
    if (near <= 0.02) return;
    const t = this.now;
    for (const at of [t, t + 0.2]) {
      this.tone(415, at, 0.16, { type: "square", gain: 0.06 * near, attack: 0.01 });
      this.tone(523, at, 0.16, { type: "square", gain: 0.05 * near, attack: 0.01 });
    }
  }

  /** The Harmattan's warning: a long siren, rising and falling twice. */
  siren(): void {
    const t = this.now;
    this.tone(420, t, 1.4, { type: "triangle", gain: 0.07, to: 880, attack: 0.2 });
    this.tone(880, t + 1.4, 1.4, { type: "triangle", gain: 0.07, to: 420 });
    this.noise(t + 0.5, 2.6, { gain: 0.04, freq: 400, type: "lowpass" });
  }

  /** A car alarm: a siren that rises and falls, then whoops. */
  carAlarm(near: number): void {
    if (near <= 0.02 || this.busy()) return;
    const t = this.now;
    for (let i = 0; i < 6; i++) this.tone(900, t + i * 0.5, 0.45, { type: "triangle", gain: 0.06 * near, to: 1500 });
    for (let i = 0; i < 8; i++) this.tone(1300, t + 3 + i * 0.18, 0.12, { type: "square", gain: 0.03 * near });
  }

  carDoor(near: number): void {
    if (near <= 0.02) return;
    const t = this.now;
    this.tone(85, t, 0.12, { type: "sine", gain: 0.25 * near, to: 55 });
    this.noise(t, 0.06, { gain: 0.08 * near, freq: 900, type: "bandpass" });
  }

  /** Low fuel: one beep at 20%, two at 10%. */
  fuelBeep(n: number): void {
    const t = this.now;
    for (let i = 0; i < n; i++) this.tone(1760, t + i * 0.16, 0.09, { type: "square", gain: 0.05 });
  }

  /** Metal on something: a thud and a rattle. */
  crash(near: number): void {
    if (near <= 0.02 || this.busy()) return;
    const t = this.now;
    this.tone(70, t, 0.25, { type: "sine", gain: 0.35 * near, to: 40 });
    this.noise(t, 0.3, { gain: 0.18 * near, freq: 1800, type: "bandpass" });
    this.noise(t + 0.05, 0.2, { gain: 0.08 * near, freq: 5000, type: "highpass" });
  }

  // ── Guns (v4 Phase 2): synthesised until the sample layer (Phase 8). `near` 0 … 1. ──

  /** A shot: a crack and a body by gun; far off, only the low thump; yours is fullest. */
  gunshot(kind: GunKind, near: number, mine: boolean): void {
    if (near <= 0.03 || this.busy(mine ? VOICE_CAP : VOICE_CAP - 8)) return;
    // v6: no two shots quite alike: a few percent of pitch either way (a rifle's burst stops sounding like a loop).
    // v8 (B10, "gunshots sound different by distance"): far off the crack goes and the boom stays (a low-pass that
    // closes with distance), and the shot comes back off the buildings: a dull slap a moment later, louder the
    // further off it is, against the shot itself.
    const far = 1 - near;
    const pitch = 1 + (Math.random() - 0.5) * (kind === "shotgun" ? 0.06 : 0.1);
    // v9: far off, the same gun as it was recorded from a distance (the library's mid takes): the crack already gone
    // soft, the range's own echo in it. Near, the cinematic take (crack, thump, tail).
    if (!mine && near < 0.5 && this.sample(`gun-${kind}-far`, 1.3 * near, pitch, { lp: 1800 + 16000 * near })) return;
    if (this.sample(`gun-${kind}`, (mine ? 0.9 : 0.7) * near, pitch, { lp: mine ? 0 : 900 + 19000 * near * near })) {
      if (far > 0.25 || mine) this.sample(`gun-${kind}`, (mine ? 0.1 : 0.1 + 0.25 * far) * Math.max(near, 0.15), 0.92, { lp: 1100, delay: 0.09 + 0.22 * far });
      return;
    }
    const t = this.now;
    const g = (mine ? 1 : 0.75) * near;
    if (kind === "shotgun") {
      this.noise(t, 0.28, { gain: 0.5 * g, freq: 1400 - far * 900, type: "lowpass" });
      this.tone(75, t, 0.3, { type: "sine", gain: 0.5 * g, to: 30 });
      if (near > 0.4) this.noise(t, 0.05, { gain: 0.25 * g, freq: 3500, type: "highpass" });
      // The pump.
      if (mine) {
        this.noise(t + 0.42, 0.05, { gain: 0.1, freq: 2200, type: "bandpass" });
        this.noise(t + 0.55, 0.05, { gain: 0.12, freq: 1800, type: "bandpass" });
      }
      return;
    }
    const len = kind === "dmr" ? 0.18 : kind === "lmg" ? 0.13 : kind === "rifle" ? 0.11 : kind === "smg" ? 0.065 : 0.09;
    const body = kind === "dmr" ? 85 : kind === "lmg" ? 120 : kind === "rifle" ? 105 : kind === "smg" ? 150 : 170;
    const gainMul = kind === "dmr" ? 0.5 : kind === "lmg" ? 0.42 : kind === "smg" ? 0.3 : 0.38;
    this.noise(t, len, { gain: gainMul * g, freq: (kind === "dmr" ? 3200 : 2600) - far * 1800, type: "lowpass" });
    this.tone(body, t, len + 0.05, { type: "sine", gain: (kind === "dmr" ? 0.45 : 0.35) * g, to: body * 0.42 });
    if (near > 0.35) this.noise(t, 0.025, { gain: 0.25 * g, freq: kind === "dmr" ? 5400 : 4200, type: "highpass" });
  }

  /** A metallic headshot ping. */
  headshotPing(): void {
    const t = this.now;
    this.tone(2400, t, 0.12, { type: "sine", gain: 0.32, to: 1800 });
    this.tone(3600, t + 0.02, 0.08, { type: "triangle", gain: 0.18 });
  }

  /** A reload: the magazine out, in, the slide. */
  reload(kind: GunKind, seconds: number): void {
    // A recorded reload (v4 rework): the handgun's, the rifle's, the shotgun's pump at the end.
    if (kind === "shotgun" ? this.sample("pump", 0.7) : this.sample(kind === "pistol" ? "reload" : "reload-rifle", 0.7)) return;
    const t = this.now;
    if (kind === "shotgun") {
      for (let i = 0; i < 4; i++) this.noise(t + 0.25 + (i * (seconds - 0.6)) / 4, 0.04, { gain: 0.1, freq: 1600, type: "bandpass" });
    } else {
      this.noise(t + 0.15, 0.05, { gain: 0.1, freq: 900, type: "bandpass" });
      this.tone(220, t + seconds * 0.55, 0.04, { type: "square", gain: 0.03 });
      this.noise(t + seconds * 0.55, 0.05, { gain: 0.14, freq: 1500, type: "bandpass" });
    }
    this.noise(t + seconds - 0.15, 0.06, { gain: 0.14, freq: 2600, type: "bandpass" });
  }

  /** The trigger on an empty magazine. */
  dryFire(): void {
    this.noise(this.now, 0.025, { gain: 0.12, freq: 3200, type: "highpass" });
  }

  /** Your shot landed: a tick (a body), a ping (a head), a deeper knock (a kill). */
  hitMarker(head: boolean, kill: boolean): void {
    const t = this.now;
    // v9: a recorded tick under each (tactile; the tones on top say which).
    this.sample("ui-tick", kill ? 0.3 : 0.4, head ? 1.35 : 1.1);
    if (kill) {
      this.tone(520, t, 0.09, { type: "triangle", gain: 0.1 });
      this.tone(780, t + 0.06, 0.12, { type: "triangle", gain: 0.09 });
    } else if (head) this.tone(1500, t, 0.07, { type: "sine", gain: 0.1, to: 1900 });
    else if (!sampleBuffer("ui-tick")) this.noise(t, 0.03, { gain: 0.12, freq: 2800, type: "bandpass" });
  }

  /**
   * A bullet striking near you, by what it struck (v9: recorded: stone cracks and spits grit, metal rings, wood
   * knocks, earth thuds; a few takes each, never twice the same pitch).
   */
  impact(near: number, surface: "concrete" | "metal" | "wood" | "soil"): void {
    if (near <= 0.05 || this.busy(VOICE_CAP - 10)) return;
    const takes = surface === "concrete" || surface === "metal" ? 3 : 2;
    if (this.sample(`impact-${surface}-${1 + Math.floor(Math.random() * takes)}`, 0.55 * near, 0.9 + Math.random() * 0.2, { lp: 2500 + 17000 * near })) return;
    const metal = surface === "metal";
    this.noise(this.now, 0.04, { gain: 0.12 * near, freq: metal ? 4200 : 1800, type: metal ? "highpass" : "bandpass" });
  }

  /**
   * v11 (row 12): a spent case landing near you: brass tinks and rings a moment (recorded metal, pitched up: sfx.mjs
   * "casing"); a shotgun's plastic hull taps.
   */
  casing(near: number, hull = false): void {
    if (near <= 0.03 || this.busy(VOICE_CAP - 12)) return;
    if (this.sample(this.take(hull ? "casing-hull" : "casing", 3), (hull ? 0.32 : 0.4) * near, 0.92 + Math.random() * 0.16, { lp: 4000 + 14000 * near })) return;
    const t = this.now;
    if (hull) return void this.noise(t, 0.03, { gain: 0.08 * near, freq: 1400, type: "bandpass" });
    const f = 5200 + Math.random() * 1600;
    this.tone(f, t, 0.09, { type: "sine", gain: 0.035 * near, to: f * 0.98 });
    this.tone(f * 1.53, t, 0.05, { type: "sine", gain: 0.02 * near, to: f * 1.5 });
  }

  /** v11 (row 9): the night's crickets in the ambience (the Africa world at night), on or off. */
  nightBed(on: boolean): void {
    this.bed?.setNight(on);
  }

  /** Armour plated on, or a pickup into the pouch. */
  plate(): void {
    const t = this.now;
    this.noise(t, 0.12, { gain: 0.12, freq: 900, type: "bandpass" });
    this.tone(180, t + 0.05, 0.08, { type: "sine", gain: 0.12, to: 120 });
  }

  /**
   * A recorded sound from the sample layer (samples.ts), if it's there: true when it played. v8 (B10): into `bus`
   * (a panner) if given, through a low-pass at `lp` Hz (0: none), `delay` seconds from now.
   */
  private sample(name: string, gain: number, rate = 1, o: { bus?: AudioNode; lp?: number; delay?: number; pan?: number } = {}): boolean {
    const ctx = this.ctx;
    const buf = sampleBuffer(name);
    if (!ctx || !buf || !this.sfx || gain <= 0.001) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (rate !== 1) src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    let head: AudioNode = g;
    if (o.lp && o.lp < 18000) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = o.lp;
      f.connect(g);
      head = f;
    }
    let out: AudioNode = o.bus ?? this.sfx;
    let panner: StereoPannerNode | null = null;
    if (o.pan) {
      panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, o.pan));
      panner.connect(out);
      out = panner;
    }
    g.connect(out);
    src.connect(head);
    // v9: let go of the bus once it's done (only this sound's own nodes: never the shared bus).
    src.onended = () => {
      g.disconnect();
      panner?.disconnect();
    };
    src.start(ctx.currentTime + (o.delay ?? 0));
    return true;
  }

  /** v8 (B10): one of a sound's n recorded takes ("step-stone-1" …), never the one played last. */
  private take(prefix: string, n: number): string {
    const last = this.lastTake.get(prefix) ?? 0;
    let k = 1 + Math.floor(Math.random() * n);
    if (k === last) k = (k % n) + 1;
    this.lastTake.set(prefix, k);
    return `${prefix}-${k}`;
  }
  private readonly lastTake = new Map<string, number>();

  /**
   * v8 (B10): a round going past your head: a short torn-air snap, from the side it passed (`pan` −1 … 1) and
   * louder the closer (`near` 0 … 1).
   */
  whiz(near: number, pan: number): void {
    if (near <= 0.05 || this.busy(VOICE_CAP - 8)) return;
    const now = this.now;
    if (now < this.whizUntil) return;
    this.whizUntil = now + 0.06;
    if (this.sample(this.take("swish", 3), 0.45 * near, 2.1 + Math.random() * 0.4, { pan })) return;
    this.noise(now, 0.07, { gain: 0.1 * near, freq: 3200, type: "bandpass" });
  }
  private whizUntil = 0;

  // ── v10: the spiders (world/spidersView.ts): made here, no recording ──

  /** Crawling out of the ground: dry earth shifting and a rattle of many legs. */
  spiderOut(near: number): void {
    if (near <= 0.03 || this.busy(VOICE_CAP - 8)) return;
    const t = this.now;
    this.noise(t, 0.4, { gain: 0.14 * near, freq: 600, type: "lowpass" });
    for (let k = 0; k < 7; k++) this.noise(t + 0.05 + k * 0.045, 0.025, { gain: 0.09 * near, freq: 3800 + k * 120, type: "bandpass" });
  }

  /** A skitter as one runs close by (legs on hard ground). */
  spiderSkitter(near: number): void {
    if (near <= 0.05 || this.busy(VOICE_CAP - 10)) return;
    const t = this.now;
    for (let k = 0; k < 5; k++) this.noise(t + k * 0.032, 0.018, { gain: 0.07 * near, freq: 4600 - k * 200, type: "bandpass" });
  }

  /**
   * 7 Dec 2026 (B10, the owner: "spider sounds"): its chitter: a fast, uneven run of mandible clicks, each a little
   * different, over a thin rasping whine. Close ones only, now and then.
   */
  spiderChitter(near: number): void {
    if (near <= 0.08 || this.busy(VOICE_CAP - 12)) return;
    const t = this.now;
    const n = 7 + Math.floor(Math.random() * 7);
    let at = t;
    const base = 2100 + Math.random() * 900;
    for (let k = 0; k < n; k++) {
      this.noise(at, 0.012, { gain: 0.11 * near * (0.6 + Math.random() * 0.4), freq: base + Math.random() * 1400, type: "bandpass" });
      at += 0.016 + Math.random() * 0.03;
    }
    this.tone(1650 + Math.random() * 300, t, at - t + 0.04, { type: "sawtooth", gain: 0.018 * near, to: 1250, attack: 0.02 });
  }

  /** B10: one turning to run at you: a rising hiss with a rattle in it. */
  spiderHiss(near: number): void {
    if (near <= 0.05 || this.busy(VOICE_CAP - 10)) return;
    const t = this.now;
    this.noise(t, 0.55, { gain: 0.15 * near, freq: 4200, type: "highpass" });
    this.noise(t + 0.08, 0.4, { gain: 0.09 * near, freq: 2600, type: "bandpass" });
    for (let k = 0; k < 6; k++) this.noise(t + 0.1 + k * 0.05, 0.02, { gain: 0.08 * near, freq: 3000 + k * 160, type: "bandpass" });
    this.tone(700, t, 0.5, { type: "sawtooth", gain: 0.03 * near, to: 1100, attack: 0.15 });
  }

  /** A bite: a hiss and a wet snap. */
  spiderBite(near: number): void {
    if (near <= 0.03 || this.busy(VOICE_CAP - 8)) return;
    const t = this.now;
    this.noise(t, 0.16, { gain: 0.16 * near, freq: 5200, type: "highpass" });
    this.tone(320, t + 0.05, 0.07, { type: "square", gain: 0.07 * near, to: 90 });
    this.sample(this.take("impact-wood", 2), 0.3 * near, 1.6);
  }

  /** Killed: a crunch and a last hiss. */
  spiderDie(near: number): void {
    if (near <= 0.03 || this.busy(VOICE_CAP - 6)) return;
    const t = this.now;
    this.sample(this.take("impact-wood", 2), 0.6 * near, 0.85);
    this.noise(t, 0.3, { gain: 0.2 * near, freq: 1200, type: "lowpass" });
    this.noise(t + 0.05, 0.35, { gain: 0.08 * near, freq: 6000, type: "highpass" });
  }

  /** v8 (B10): a chest's heavy lid swung open, and its hinge (`near` 0 … 1). */
  chest(near: number): void {
    if (near <= 0.03) return;
    if (this.sample("chest-open", 0.5 * near, 0.97 + Math.random() * 0.06)) return;
    this.crate();
  }

  /** A car blowing up: a deep boom, a roar of noise, debris after. */
  explosion(near: number): void {
    if (this.sample("explosion", 0.9 * near)) return;
    const t = this.now;
    this.tone(60, t, 1.2, { type: "sine", gain: 0.6 * near, to: 25 });
    this.noise(t, 1.4, { gain: 0.45 * near, freq: 500, type: "lowpass" });
    this.noise(t + 0.02, 0.5, { gain: 0.2 * near, freq: 3000, type: "highpass" });
    for (let i = 0; i < 5; i++) this.noise(t + 0.4 + i * 0.13, 0.08, { gain: 0.06 * near, freq: 2500, type: "bandpass" });
  }

  private engineNodes: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;

  /**
   * The engine you hear (yours, or the nearest car going): `level` 0 … 1
   * (0 stops it), `rev` 0 … 1 (its speed). One voice, kept running.
   */
  engine(level: number, rev: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const t = ctx.currentTime;
    if (level <= 0.01) {
      if (this.engineNodes) {
        const n = this.engineNodes;
        this.engineNodes = null;
        n.gain.gain.setTargetAtTime(0, t, 0.08);
        n.osc.stop(t + 0.4);
        n.sub.stop(t + 0.4);
      }
      return;
    }
    if (!this.engineNodes) {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = "sawtooth";
      sub.type = "square";
      filter.type = "lowpass";
      filter.frequency.value = 400;
      gain.gain.value = 0;
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(this.sfx);
      osc.start();
      sub.start();
      this.engineNodes = { osc, sub, gain, filter };
    }
    const n = this.engineNodes;
    const f = 38 + rev * 70;
    n.osc.frequency.setTargetAtTime(f, t, 0.1);
    n.sub.frequency.setTargetAtTime(f / 2, t, 0.1);
    n.filter.frequency.setTargetAtTime(300 + rev * 900, t, 0.1);
    n.gain.gain.setTargetAtTime(0.05 * level * (0.6 + rev * 0.4), t, 0.1);
  }

  /** A foot in a puddle: a wet slap and a spray. */
  splash(mine: boolean, big = false): void {
    const t = this.now;
    this.noise(t, 0.16, { gain: mine ? 0.16 : 0.07, freq: 1500, type: "bandpass" });
    this.noise(t + 0.03, 0.22, { gain: mine ? 0.1 : 0.05, freq: 3800, type: "highpass" });
    if (!big) return;
    // v6 max (3.5): a body going in: the plunge, the water thrown up and falling back, the bubbles.
    const k = mine ? 1 : 0.45;
    this.tone(120, t, 0.22, { type: "sine", gain: 0.2 * k, to: 55 });
    this.noise(t, 0.5, { gain: 0.14 * k, freq: 700, type: "lowpass" });
    this.noise(t + 0.18, 0.55, { gain: 0.07 * k, freq: 2600, type: "bandpass" });
    for (let i = 0; i < 4; i++) this.tone(380 + Math.random() * 400, t + 0.25 + i * 0.07, 0.05, { type: "sine", gain: 0.03 * k, to: 700 + Math.random() * 300 });
  }

  /** v6 max (3.5): your stroke (swimming) or a step through deep water: a slosh and a little spray. */
  stroke(swim: boolean): void {
    const t = this.now;
    this.noise(t, swim ? 0.3 : 0.2, { gain: swim ? 0.06 : 0.045, freq: 850, type: "bandpass" });
    this.noise(t + 0.05, 0.18, { gain: 0.025, freq: 3200, type: "highpass" });
  }

  /** A ball picked up, or dropped in a basket. */
  ball(banked: boolean): void {
    const t = this.now;
    this.tone(banked ? 180 : 240, t, 0.12, { type: "sine", gain: 0.2, to: banked ? 110 : 160 });
    this.noise(t, 0.05, { gain: 0.06, freq: 900, type: "lowpass" });
  }

  // ── Open worlds (SPEC-V3 §7, Phase 3) ──────────────────────────────────────

  /**
   * The sky laser coming down: a rising, tightening whine over `dur`
   * seconds; `near` 0 … 1 (far beams are barely there, out of range silent).
   */
  skyWarn(dur: number, near: number): void {
    if (near <= 0.03 || this.busy(VOICE_CAP - 4)) return;
    const t = this.now;
    this.tone(180, t, dur + 0.05, { type: "sawtooth", gain: 0.045 * near, to: 1500, attack: dur * 0.9 });
    this.tone(270, t, dur + 0.05, { type: "sine", gain: 0.07 * near, to: 2200, attack: dur * 0.9 });
  }

  /** It hits: a white crack, a deep thump and the hiss of the smoke. */
  skyHit(near: number): void {
    const t = this.now;
    // Several struck at once far away (Ball Haunt's catches come in batches): one stands for them all.
    if (near < 0.5) {
      if (t - this.farZapAt < 0.08) return;
      this.farZapAt = t;
    }
    const g = Math.max(0.12, near);
    this.noise(t, 0.09, { gain: 0.55 * g, freq: 2600, type: "highpass" });
    this.tone(95, t, 0.7, { type: "sine", gain: 0.5 * g, to: 34 });
    this.tone(1900, t, 0.22, { type: "sawtooth", gain: 0.045 * g, to: 280 });
    this.noise(t + 0.05, 1.3, { gain: 0.1 * g, freq: 900, type: "lowpass" });
  }

  /** Into the backpack: a soft double click and a cloth rustle. */
  /**
   * v9: money picked up: a coin's ring and a rattle of a stack (1: a note bundle's riffle and a register's bell).
   * A sample named "pickup-cash" (assets-site or custom-assets/sfx) takes over.
   */
  cash(kind: number): void {
    if (this.sample("pickup-cash", 0.5, kind ? 0.95 : 1.05)) return;
    const t = this.now;
    for (let k = 0; k < 4; k++) {
      const at = t + k * 0.045 + (k % 2) * 0.01;
      this.tone(2900 + k * 370, at, 0.09, { type: "sine", gain: 0.05 - k * 0.008 });
      this.tone(4350 + k * 210, at, 0.05, { type: "triangle", gain: 0.025 });
      this.noise(at, 0.03, { gain: 0.035, freq: 6200, type: "bandpass" });
    }
    if (kind) {
      for (let k = 0; k < 6; k++) this.noise(t + 0.18 + k * 0.022, 0.02, { gain: 0.05, freq: 3600 + k * 150, type: "bandpass" });
      this.tone(1760, t + 0.32, 0.35, { type: "sine", gain: 0.07 });
      this.tone(2637, t + 0.32, 0.3, { type: "sine", gain: 0.04 });
    }
  }

  /** A pickup: v9, a gun or its rounds rattle as they're seated (recorded); anything else, the old chime. */
  pickup(gun = false): void {
    if (gun && this.sample("pickup-gun", 0.6, 0.97 + Math.random() * 0.06)) return;
    const t = this.now;
    this.tone(660, t, 0.05, { type: "triangle", gain: 0.1 });
    this.tone(990, t + 0.06, 0.06, { type: "triangle", gain: 0.08 });
    this.noise(t, 0.12, { gain: 0.05, freq: 2400, type: "bandpass" });
  }

  /** v10 (row 15): a body crumbling to dust: a dry, falling hiss of grains. */
  dustSnap(): void {
    const t = this.now;
    this.noise(t, 1.4, { gain: 0.05, freq: 2600, type: "bandpass" });
    for (let k = 0; k < 10; k++) this.noise(t + 0.08 + k * 0.09, 0.04, { gain: 0.035, freq: 5200 - k * 250, type: "bandpass" });
  }

  /** v5: each item used has its own sound. */
  useItem(kind: string): void {
    const t = this.now;
    switch (kind) {
      case "kola": // An injector: click, hiss, the rush.
        this.noise(t, 0.02, { gain: 0.1, freq: 3000, type: "bandpass" });
        this.noise(t + 0.03, 0.28, { gain: 0.08, freq: 5200, type: "highpass" });
        this.tone(220, t + 0.1, 0.4, { type: "sine", gain: 0.06, to: 660 });
        break;
      case "glyph-shield": // v11: the hands sweep the sign (the glyph's own sorcery is Sound.glyph, as it burns).
      case "glyph-portal":
        this.sweep(t, 0.35, 600, 2400, { gain: 0.06, q: 1.4, attack: 0.2 });
        this.noise(t + 0.3, 0.03, { gain: 0.06, freq: 3600, type: "bandpass" });
        break;
      case "zobo": // A flask: two gulps.
        this.tone(260, t, 0.12, { type: "sine", gain: 0.16, to: 140 });
        this.tone(240, t + 0.2, 0.12, { type: "sine", gain: 0.14, to: 130 });
        break;
      case "big-bag": // A long zip.
        for (let k = 0; k < 7; k++) this.noise(t + k * 0.035, 0.03, { gain: 0.07, freq: 3400 + k * 300, type: "bandpass" });
        break;
      case "smoke-pot": // The pin, then the hiss of the canister.
        this.tone(1900, t, 0.04, { type: "triangle", gain: 0.07 });
        this.noise(t + 0.08, 1.1, { gain: 0.12, freq: 2600, type: "highpass" });
        break;
      case "talking-drum": // A scanner's sweep.
        this.tone(700, t, 0.16, { type: "sine", gain: 0.09, to: 1500 });
        this.tone(1500, t + 0.2, 0.09, { type: "sine", gain: 0.08 });
        break;
      case "aso-ebi": // Cloth pulled on.
        this.noise(t, 0.22, { gain: 0.09, freq: 1700, type: "bandpass" });
        break;
      case "decoy-flag": // A flag shaken out.
        for (let k = 0; k < 4; k++) this.noise(t + k * 0.07, 0.06, { gain: 0.07, freq: 1100, type: "bandpass" });
        break;
      case "zone-shield": // A shield coming up.
        this.tone(180, t, 0.45, { type: "triangle", gain: 0.09, to: 720 });
        break;
      case "jerrycan": // Fuel poured.
        this.noise(t, 0.5, { gain: 0.08, freq: 900, type: "bandpass" });
        break;
      case "titan-serum": // An auto-injector's punch, then a low surge and a heartbeat.
        this.noise(t, 0.03, { gain: 0.12, freq: 2400, type: "bandpass" });
        this.tone(70, t + 0.05, 0.7, { type: "sawtooth", gain: 0.09, to: 140 });
        this.tone(55, t + 0.45, 0.16, { type: "sine", gain: 0.2, to: 40 });
        this.tone(55, t + 0.7, 0.16, { type: "sine", gain: 0.16, to: 40 });
        break;
      case "med-kit": // v7: a zip torn open, a syringe's click, a breath let out.
        this.noise(t, 0.22, { gain: 0.08, freq: 2600, type: "bandpass" });
        this.noise(t + 0.3, 0.025, { gain: 0.12, freq: 3200, type: "highpass" });
        this.noise(t + 0.45, 0.6, { gain: 0.035, freq: 700, type: "lowpass" });
        this.tone(330, t + 0.5, 0.5, { type: "sine", gain: 0.03, to: 520 });
        break;
      case "fools-gold": // v7 (H8): a pouch shaken out: stones clinking onto the ground.
        this.noise(t, 0.12, { gain: 0.05, freq: 900, type: "bandpass" });
        for (let k = 0; k < 4; k++) this.tone(2400 + k * 330, t + 0.12 + k * 0.07, 0.07, { type: "triangle", gain: 0.04 });
        break;
      case "map-print": // Paper unfolded, then a sweep and three pings.
        this.noise(t, 0.18, { gain: 0.08, freq: 1500, type: "bandpass" });
        this.tone(500, t + 0.15, 0.3, { type: "sine", gain: 0.07, to: 1400 });
        for (let k = 0; k < 3; k++) this.tone(1760, t + 0.5 + k * 0.14, 0.08, { type: "sine", gain: 0.06 });
        break;
      case "danfo-key": // A key fob's two chirps.
        this.tone(2100, t, 0.06, { type: "square", gain: 0.04 });
        this.tone(2100, t + 0.11, 0.06, { type: "square", gain: 0.04 });
        break;
      default:
        this.noise(t, 0.09, { gain: 0.06, freq: 2100, type: "bandpass" });
        this.tone(520, t, 0.08, { type: "triangle", gain: 0.06, to: 780 });
    }
  }

  /** The backpack's full: a dull knock. */
  full(): void {
    const t = this.now;
    this.tone(140, t, 0.12, { type: "square", gain: 0.06, to: 110 });
  }

  /** Airfall's flare goes up: a fizzing hiss rising into the sky. */
  flare(near: number): void {
    const t = this.now;
    const g = Math.max(0.2, near);
    this.noise(t, 1.6, { gain: 0.12 * g, freq: 3000, type: "bandpass" });
    this.tone(500, t, 1.4, { type: "sawtooth", gain: 0.02 * g, to: 1600, attack: 0.3 });
  }

  /** A crate opened: wood knocks and a creak. */
  crate(): void {
    const t = this.now;
    this.tone(180, t, 0.08, { type: "triangle", gain: 0.12, to: 130 });
    this.tone(160, t + 0.09, 0.08, { type: "triangle", gain: 0.1, to: 120 });
    this.tone(420, t + 0.15, 0.3, { type: "sawtooth", gain: 0.025, to: 300 });
  }

  /** One heartbeat, lub-dub; `level` 0 … 1 makes it harder (the zone's meter). */
  heartbeat(level: number): void {
    const t = this.now;
    const g = 0.18 + 0.32 * level;
    this.tone(58, t, 0.2, { type: "sine", gain: g, to: 40 });
    this.tone(52, t + 0.16, 0.18, { type: "sine", gain: g * 0.65, to: 38 });
  }

  // ── v7: near death (COD-style): the world muffled, a slow heavy heart, laboured breath, a struggling voice ──

  /** The world's sound muffled, 0 (clear) … 1 (as if under a blanket); the body's own sounds stay clear. */
  muffle(level: number): void {
    if (!this.ctx || !this.muffleF) return;
    const k = Math.max(0, Math.min(1, level));
    this.muffleF.frequency.setTargetAtTime(20000 * Math.pow(550 / 20000, k * 0.9), this.ctx.currentTime, 0.3);
  }

  /** One slow, heavy heartbeat, lub-dub, deeper and louder the nearer to death (`level` 0 … 1). */
  weakHeart(level: number): void {
    const t = this.now;
    const g = 0.3 + 0.4 * level;
    this.tone(50, t, 0.26, { type: "sine", gain: g, to: 33, bus: this.body ?? undefined });
    this.tone(44, t + 0.22, 0.24, { type: "sine", gain: g * 0.6, to: 31, bus: this.body ?? undefined });
    this.noise(t, 0.06, { gain: 0.06 * g, freq: 180, type: "lowpass", bus: this.body ?? undefined });
  }

  /** A laboured breath: a ragged gasp in (the throat catching, nearer death) or a shaking breath out. */
  weakBreath(level: number, inhale: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.body || !this.noiseBuf) return;
    const t = this.now;
    const dur = inhale ? 0.5 + 0.35 * level : 0.75 + 0.5 * level;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f1 = ctx.createBiquadFilter();
    f1.type = "bandpass";
    f1.Q.value = 1.4;
    f1.frequency.setValueAtTime(inhale ? 1000 : 950, t);
    f1.frequency.linearRampToValueAtTime(inhale ? 1800 : 600, t + dur);
    const f2 = ctx.createBiquadFilter();
    f2.type = "lowpass";
    f2.frequency.value = 3600;
    const g = ctx.createGain();
    const peak = (inhale ? 0.075 : 0.05) * (0.6 + 0.6 * level);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * (inhale ? 0.4 : 0.12));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // The shake: the breath trembles, harder near the end.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7 + 5 * level;
    const depth = ctx.createGain();
    depth.gain.value = peak * (0.25 + 0.5 * level);
    lfo.connect(depth).connect(g.gain);
    src.connect(f1).connect(f2).connect(g).connect(this.body);
    this.voices += 2;
    src.onended = this.voiceEnded;
    lfo.onended = this.voiceEnded;
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    lfo.start(t);
    lfo.stop(t + dur + 0.02);
    // The throat catching on a gasp in.
    if (inhale && level > 0.3) this.tone(210 + 50 * level, t + 0.04, dur * 0.55, { type: "sawtooth", gain: 0.006 + 0.012 * level, to: 270, bus: this.body, attack: 0.07 });
  }

  /** A struggling voice: a strained "uhh", the pitch sinking (a voice through three formants, over breath). */
  weakGroan(level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.body) return;
    const t = this.now;
    const dur = 0.5 + 0.3 * Math.random();
    const f0 = 200 + Math.random() * 30;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.72, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * (0.5 + 0.5 * level), t + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const [fr, q, k] of [[720, 6, 1], [1150, 8, 0.6], [2500, 10, 0.25]] as const) {
      const b = ctx.createBiquadFilter();
      b.type = "bandpass";
      b.frequency.value = fr;
      b.Q.value = q;
      const bg = ctx.createGain();
      bg.gain.value = k * 3;
      osc.connect(b).connect(bg).connect(g);
    }
    g.connect(this.body);
    this.voices++;
    osc.onended = this.voiceEnded;
    osc.start(t);
    osc.stop(t + dur + 0.02);
    this.noise(t, dur * 0.8, { gain: 0.02, freq: 1300, type: "bandpass", bus: this.body });
  }

  /** The zone starts closing: two low notes on a horn. */
  zoneAlert(): void {
    const t = this.now;
    this.tone(hz(45), t, 0.45, { type: "sawtooth", gain: 0.07, attack: 0.04 });
    this.tone(hz(45) * 1.5, t + 0.5, 0.6, { type: "sawtooth", gain: 0.07, attack: 0.04 });
  }

  // ── Free For All (SPEC-V3 §4, Phase 4) ─────────────────────────────────────

  /** A parry: a sharp clap of forearms and a ring. */
  parry(): void {
    const t = this.now;
    this.noise(t, 0.05, { gain: 0.3, freq: 3200, type: "highpass" });
    this.tone(1250, t, 0.25, { type: "triangle", gain: 0.07, to: 1100 });
  }

  /** Down on the ground: a body's thud and the dust. `near` 0 … 1. */
  thud(near: number): void {
    if (near <= 0.05) return;
    const t = this.now;
    this.tone(62, t, 0.3, { type: "sine", gain: 0.45 * near, to: 34 });
    this.noise(t + 0.02, 0.35, { gain: 0.12 * near, freq: 500, type: "lowpass" });
  }

  /** A flag in someone's hands: a talking-drum rise (yours: louder and higher). */
  flag(mine: boolean): void {
    const t = this.now;
    const g = mine ? 0.3 : 0.14;
    this.tone(mine ? 190 : 150, t, 0.16, { type: "sine", gain: g, to: mine ? 320 : 240 });
    this.tone(mine ? 260 : 200, t + 0.15, 0.22, { type: "sine", gain: g * 0.8, to: mine ? 420 : 300 });
  }

  /** Treasure Hunt: a box's lid; then a treasure found (a bright rising chime) or nothing. */
  treasure(mine: boolean, near = 1): void {
    if (near <= 0.02) return;
    const t = this.now;
    const g = (mine ? 0.22 : 0.1) * near;
    for (const [k, f] of [523, 659, 784, 1047].entries()) this.tone(f, t + k * 0.07, 0.5, { type: "triangle", gain: g * (1 - k * 0.12), attack: 0.004 });
    this.tone(2093, t + 0.28, 0.9, { type: "sine", gain: g * 0.35, attack: 0.002 });
    // v11 (row 16): yours, a glittering swell under it.
    if (mine) this.cine("reveal");
  }

  /**
   * v7 (H6): an upload has started: a klaxon everyone hears, wherever they are
   * (two falling whoops and a low horn): the hunt ends at the machine.
   */
  uploadAlarm(): void {
    const t = this.now;
    for (let i = 0; i < 2; i++) {
      this.tone(980, t + i * 0.55, 0.5, { type: "sawtooth", gain: 0.06, to: 420, attack: 0.02 });
      this.tone(990, t + i * 0.55, 0.5, { type: "square", gain: 0.025, to: 430, attack: 0.02 });
    }
    this.tone(hz(45) * 1.5, t + 1.15, 0.9, { type: "sawtooth", gain: 0.07, attack: 0.05 });
  }

  /** v7 (H8): Fool's Gold sprung: a dull clunk of stone, then a falling two-note honk; `near` 0…1. */
  fooled(near = 1): void {
    const t = this.now;
    const g = Math.max(0.2, Math.min(1, near));
    this.noise(t, 0.06, { gain: 0.1 * g, freq: 600, type: "bandpass" });
    this.tone(330, t + 0.08, 0.22, { type: "sawtooth", gain: 0.05 * g, to: 300 });
    this.tone(220, t + 0.32, 0.4, { type: "sawtooth", gain: 0.05 * g, to: 150 });
  }

  /** v7 (H6): the machine's pulse while it uploads, a deep thump with a rising tail; `near` 0…1 (never silent). */
  uploadPulse(near: number): void {
    const t = this.now;
    const g = 0.3 + 0.7 * Math.max(0, Math.min(1, near));
    this.tone(70, t, 0.45, { type: "sine", gain: 0.3 * g, to: 42 });
    this.tone(330, t + 0.05, 0.4, { type: "triangle", gain: 0.03 * g, to: 660 });
  }

  /** The upload machine: a scanning beep each `step` (0…1 along), then a long confirm tone when done. */
  uploadBeep(along: number, done = false): void {
    const t = this.now;
    if (done) {
      this.tone(880, t, 0.18, { type: "square", gain: 0.06 });
      this.tone(1320, t + 0.16, 0.6, { type: "square", gain: 0.06 });
      return;
    }
    this.tone(600 + along * 700, t, 0.07, { type: "square", gain: 0.035 });
  }

  /** The radio: a burst of static and two blips (a hint is in). */
  /** Dead Streets (§3.4 #18): a church bell far off, soft (a sanctuary near). Never a jump scare. */
  bell(near: number): void {
    if (near <= 0.02) return;
    const t = this.now;
    for (const [f, g] of [[392, 1], [784, 0.35], [1175, 0.18]] as const) this.tone(f, t, 3.2, { type: "sine", gain: 0.05 * g * near, attack: 0.005 });
  }

  /** A Screamer's call (§3.4 #2): a rising, ragged wail. */
  scream(near: number): void {
    if (near <= 0.02) return;
    const t = this.now;
    this.tone(420, t, 1.1, { type: "sawtooth", gain: 0.06 * near, to: 980, attack: 0.08 });
    this.noise(t, 1.0, { gain: 0.05 * near, freq: 1400, type: "bandpass" });
  }

  /** The talking drum before a horde (§3.4 #1): three quick bent tones. */
  talkingDrum(): void {
    const t = this.now;
    [0, 0.18, 0.32].forEach((at, i) => this.tone(i === 1 ? 220 : 180, t + at, 0.22, { type: "sine", gain: 0.12, to: i === 1 ? 300 : 120, attack: 0.005 }));
  }

  radio(): void {
    const t = this.now;
    this.noise(t, 0.35, { gain: 0.08, freq: 2000, type: "bandpass" });
    this.tone(880, t + 0.38, 0.07, { type: "square", gain: 0.05 });
    this.tone(1320, t + 0.48, 0.09, { type: "square", gain: 0.05 });
  }

  /** A stash spot searched and empty: a hollow knock. */
  /**
   * v7 (H5): a trapped chest goes off: a shrill, wavering shriek (three detuned
   * screams climbing), a crack, then the flare's hiss going up. `near` 0…1.
   */
  shriek(near: number): void {
    if (near <= 0.02) return;
    const t = this.now;
    const g = Math.max(0.25, near);
    this.noise(t, 0.12, { gain: 0.18 * g, freq: 2400, type: "highpass" });
    for (const [f, d] of [[1150, 0], [1210, 0.03], [1590, 0.06]] as const) {
      this.tone(f, t + d, 0.5, { type: "sawtooth", gain: 0.035 * g, to: f * 1.9, attack: 0.03 });
      this.tone(f * 1.9, t + d + 0.5, 0.7, { type: "sawtooth", gain: 0.03 * g, to: f * 1.4 });
    }
    this.tone(2600, t + 0.1, 1.1, { type: "square", gain: 0.012 * g, to: 3400 });
    this.flare(near);
  }

  empty(): void {
    const t = this.now;
    this.tone(210, t, 0.09, { type: "triangle", gain: 0.1, to: 160 });
    this.noise(t, 0.08, { gain: 0.05, freq: 1200, type: "bandpass" });
  }

  win(): void {
    const t = this.now;
    [hz(72), hz(76), hz(79), hz(84)].forEach((f, i) =>
      this.tone(f, t + i * 0.11, 0.35, { type: "triangle", gain: 0.22 }),
    );
    this.tone(hz(67), t + 0.44, 0.6, { type: "triangle", gain: 0.12 });
  }

  lose(): void {
    const t = this.now;
    [hz(64), hz(62), hz(60)].forEach((f, i) => this.tone(f, t + i * 0.22, 0.4, { type: "triangle", gain: 0.16 }));
  }

  /** Victory's sting under the cinematic: a boom, then a cut of a downloaded track (v4 rework: no chords made here). */
  victory(): void {
    const t = this.now;
    this.tone(62, t, 0.7, { type: "sine", gain: 0.32, to: 38 });
    this.noise(t, 0.5, { gain: 0.08, freq: 260, type: "lowpass" });
    this.score.sting("victory", "ending");
  }

  /** Defeat's sting: a boom, then a dark cut of a downloaded track. */
  defeat(): void {
    const t = this.now;
    this.tone(55, t, 0.9, { type: "sine", gain: 0.3, to: 32 });
    this.noise(t, 0.6, { gain: 0.07, freq: 180, type: "lowpass" });
    this.score.sting("defeat");
  }

  /** v6: the daily chest: the lid's wooden knock, then a bright chime and coins. */
  chestOpen(): void {
    const t = this.now;
    this.noise(t, 0.09, { gain: 0.16, freq: 380, type: "lowpass" });
    this.tone(150, t, 0.14, { type: "sine", gain: 0.22, to: 85 });
    for (const [k, f] of [784, 988, 1175, 1568].entries()) this.tone(f, t + 0.42 + k * 0.06, 0.45, { type: "triangle", gain: 0.13 * (1 - k * 0.12), attack: 0.004 });
    for (let k = 0; k < 6; k++) this.tone(2300 + k * 190, t + 0.46 + k * 0.05, 0.05, { type: "square", gain: 0.022 });
  }

  ui(): void {
    // v9 (the owner: "UI sounds should feel tactile and premium"): a firm recorded press. v11 (the owner: "beep sound
    // when i click a button should be changed to a mouse click sound"): a mouse button's click, recorded (sfx.mjs);
    // until it has loaded, the same made here: a bright plastic tick and its softer release (no tone: that was the beep).
    if (this.sample("ui-tap", 0.5, 0.98 + Math.random() * 0.04)) return;
    const t = this.now;
    this.noise(t, 0.012, { gain: 0.22, freq: 3200, type: "bandpass" });
    this.noise(t, 0.006, { gain: 0.1, freq: 900, type: "bandpass" });
    this.noise(t + 0.062, 0.01, { gain: 0.1, freq: 2600, type: "bandpass" });
  }

  /** v8 (A2): DROPPING IN: a rising wind rush with a low thump at its end. */
  dropWhoosh(): void {
    const t = this.now;
    this.noise(t, 0.7, { gain: 0.12, freq: 900, type: "bandpass" });
    this.noise(t + 0.15, 0.55, { gain: 0.06, freq: 2600, type: "bandpass" });
    this.tone(70, t + 0.55, 0.35, { type: "sine", gain: 0.25, to: 42 });
  }

  /** v8 (A1): the end screen's XP roll, one dry tick per 50 XP. */
  xpTick(): void {
    if (this.busy(VOICE_CAP - 8)) return;
    const t = this.now;
    this.noise(t, 0.01, { gain: 0.05, freq: 4200, type: "highpass" });
    this.tone(1480, t, 0.035, { type: "square", gain: 0.018, attack: 0.002 });
  }

  /** v8 (A1): a rank up: a rising bright chime over a soft low hit. */
  rankChime(): void {
    const t = this.now;
    this.tone(90, t, 0.4, { type: "sine", gain: 0.22, to: 60 });
    for (const [k, f] of [hz(76), hz(79), hz(83), hz(88)].entries()) this.tone(f, t + k * 0.07, 0.7 - k * 0.1, { type: "triangle", gain: 0.12, attack: 0.004 });
    for (let k = 0; k < 5; k++) this.tone(2600 + k * 260, t + 0.3 + k * 0.04, 0.06, { type: "sine", gain: 0.03 });
  }

  /** v8 (A1): a loot card flips in: a short airy whoosh; Legendary and up add a gold glint. */
  cardFlip(gold = false): void {
    const t = this.now;
    this.noise(t, 0.16, { gain: 0.06, freq: 1800, type: "bandpass" });
    this.tone(320, t, 0.12, { type: "sine", gain: 0.05, to: 520 });
    if (gold) for (let k = 0; k < 4; k++) this.tone(3100 + k * 340, t + 0.12 + k * 0.05, 0.12, { type: "sine", gain: 0.035, attack: 0.003 });
  }
  // ── v11 (row 16): the glyphs' sorcery and the cinematic set ──────────────────────────────────────
  //
  // The owner: "Glyph light appearing should have its sci-fi sfx like in Doctor Strange" and "more cinematic sfx,
  // up to 25, for the game feel". Each is synthesised here; a recorded one dropped in custom-assets/sfx (or
  // assets-site) under `glyph-<1..4>` or `cine-<name>` takes over.

  private crackBuf: AudioBuffer | null = null;

  /** A sparkler's crackle: sparse, sharp ticks of every size (2 s, made once, looped). */
  private crackleBuf(): AudioBuffer | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (this.crackBuf) return this.crackBuf;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2);
    const b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    let i = 0;
    while (i < len) {
      i += Math.floor(sr * (0.0015 + Math.random() * Math.random() * 0.028));
      const a = 0.2 + Math.random() * 0.8;
      const n = 6 + Math.floor(Math.random() * 70);
      for (let k = 0; k < n && i + k < len; k++) d[i + k] += (Math.random() * 2 - 1) * a * Math.exp(-k / (n * 0.3));
    }
    this.crackBuf = b;
    return b;
  }

  /** Crackle from `at` for `dur`, band-passed round `freq`, swelling over `swell` s then dying away. */
  private crackle(at: number, dur: number, o: { gain: number; freq: number; swell?: number; q?: number; rate?: number }): void {
    const ctx = this.ctx;
    const buf = this.crackleBuf();
    if (!ctx || !buf || !this.sfx) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = o.freq;
    f.Q.value = o.q ?? 0.7;
    const g = ctx.createGain();
    const sw = Math.max(0.005, Math.min(dur * 0.8, o.swell ?? 0.05));
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), at + sw);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(this.sfx);
    this.voices++;
    src.onended = () => {
      this.voiceEnded();
      g.disconnect();
    };
    src.start(at, Math.random() * 1.5);
    src.stop(at + dur + 0.02);
  }

  /** A whirring ring: a tone whose loudness beats fast (`rate` Hz gliding to `rateTo`), its pitch gliding to `to`. */
  private whirl(freq: number, at: number, dur: number, o: { gain: number; to?: number; rate?: number; rateTo?: number; type?: OscillatorType; attack?: number }): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "sawtooth";
    osc.frequency.setValueAtTime(freq, at);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), at + dur);
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(o.rate ?? 12, at);
    if (o.rateTo) lfo.frequency.exponentialRampToValueAtTime(o.rateTo, at + dur);
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    const am = ctx.createGain();
    am.gain.value = 0.5;
    lfo.connect(depth).connect(am.gain);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = Math.min(9000, (o.to ?? freq) * 6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), at + (o.attack ?? 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(am).connect(lp).connect(g).connect(this.sfx);
    this.voices++;
    osc.onended = () => {
      this.voiceEnded();
      g.disconnect();
      lfo.disconnect();
    };
    osc.start(at);
    lfo.start(at);
    osc.stop(at + dur + 0.02);
    lfo.stop(at + dur + 0.02);
  }

  /** A whoosh: noise through a narrow band sweeping `f0` → `f1`, swelling over `attack` (default most of it). */
  private sweep(at: number, dur: number, f0: number, f1: number, o: { gain: number; q?: number; attack?: number }): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf || !this.sfx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = o.q ?? 2;
    f.frequency.setValueAtTime(f0, at);
    f.frequency.exponentialRampToValueAtTime(f1, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), at + (o.attack ?? dur * 0.65));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(this.sfx);
    this.voices++;
    src.onended = () => {
      this.voiceEnded();
      g.disconnect();
    };
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.02);
  }

  /** A brass-like swell (the trailer "braam"): a sawtooth through a low-pass that opens and closes. */
  private brass(freq: number, at: number, dur: number, o: { gain: number; open?: number; attack?: number; to?: number }): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 1.2;
    const atk = o.attack ?? 0.08;
    lp.frequency.setValueAtTime(freq * 1.5, at);
    lp.frequency.exponentialRampToValueAtTime(o.open ?? freq * 9, at + atk + 0.15);
    lp.frequency.exponentialRampToValueAtTime(freq * 1.2, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), at + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    lp.connect(g).connect(this.sfx);
    for (const det of [1, 1.006, 0.497]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq * det, at);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to * det), at + dur);
      osc.connect(lp);
      this.voices++;
      osc.onended = () => {
        this.voiceEnded();
        osc.disconnect();
      };
      osc.start(at);
      osc.stop(at + dur + 0.02);
    }
  }

  /** An inharmonic ring (a struck singing bowl): partials that beat against a twin a hair off, and fade. */
  private shimmer(at: number, dur: number, f: number, gain: number): void {
    const R = [1, 2.76, 5.4, 8.93];
    for (let k = 0; k < R.length; k++) {
      const d = dur * (1 - k * 0.18);
      this.tone(f * R[k], at + k * 0.012, d, { type: "sine", gain: gain / (1 + k * 0.7), attack: 0.015 });
      this.tone(f * R[k] * 1.004, at + k * 0.012, d, { type: "sine", gain: gain / (1.4 + k * 0.7), attack: 0.02 });
    }
  }

  /**
   * A glyph burning into being (`near` 0–1, `scale` its size; `delay` s before it starts):
   *   1 Mandala    the welding arc catching, the ring burning itself round: a sparkler's crackle, a whirr spinning up
   *   2 Celestial  a heartbeat under a rising swell of stars and a bowl's ring
   *   3 Ancestral  magma: a deep growl swelling under a heavy crackle, cooling to a ring of metal
   *   4 Shatter    there at once: a lightning crack, a violent spin winding down, a spray of sparks
   */
  glyph(kind: 1 | 2 | 3 | 4, near: number, scale = 1, delay = 0): void {
    if (near <= 0.02) return;
    if (this.sample(`glyph-${kind}`, 0.75 * near, 1, { delay })) return;
    if (this.busy(VOICE_CAP - 12)) return;
    const t = this.now + delay;
    const g = Math.min(1, near) * (0.75 + 0.25 * Math.min(1.6, scale));
    switch (kind) {
      case 1:
        this.noise(t, 0.035, { gain: 0.18 * g, freq: 5200, type: "highpass" });
        this.crackle(t, 1.7, { gain: 0.24 * g, freq: 4300, swell: 0.22, q: 0.6 });
        this.crackle(t + 0.06, 1.3, { gain: 0.12 * g, freq: 1700, swell: 0.4, q: 1.2, rate: 0.7 });
        this.whirl(170, t + 0.05, 1.6, { gain: 0.05 * g, to: 340, rate: 8, rateTo: 28, attack: 0.55 });
        this.sweep(t, 0.95, 380, 3400, { gain: 0.09 * g, q: 2.5 });
        this.shimmer(t + 0.4, 1.5, 1320, 0.028 * g);
        break;
      case 2:
        this.tone(56, t, 0.24, { type: "sine", gain: 0.3 * g, to: 40 });
        this.tone(56, t + 0.3, 0.24, { type: "sine", gain: 0.22 * g, to: 40 });
        this.whirl(110, t, 2.3, { gain: 0.07 * g, to: 220, rate: 4, rateTo: 15, type: "triangle", attack: 1.2 });
        this.sweep(t + 0.1, 1.7, 300, 5200, { gain: 0.06 * g, q: 4 });
        this.shimmer(t + 0.45, 2.1, 1760, 0.032 * g);
        this.crackle(t + 0.3, 1.5, { gain: 0.08 * g, freq: 6200, swell: 0.6 });
        break;
      case 3:
        this.whirl(48, t, 2.1, { gain: 0.15 * g, to: 74, rate: 6, rateTo: 11, attack: 0.6 });
        this.tone(92, t, 0.9, { type: "sine", gain: 0.26 * g, to: 44 });
        this.sweep(t, 1.3, 200, 1500, { gain: 0.1 * g, q: 1.5 });
        this.crackle(t + 0.1, 1.9, { gain: 0.2 * g, freq: 1500, swell: 0.6, q: 0.9, rate: 0.6 });
        this.shimmer(t + 0.95, 1.3, 880, 0.028 * g);
        break;
      case 4:
        this.noise(t, 0.08, { gain: 0.34 * g, freq: 2800, type: "highpass" });
        this.tone(70, t, 0.95, { type: "sine", gain: 0.4 * g, to: 32 });
        this.whirl(260, t, 1.7, { gain: 0.07 * g, to: 140, rate: 30, rateTo: 11, attack: 0.02 });
        this.crackle(t, 1.4, { gain: 0.3 * g, freq: 3600, swell: 0.02, q: 0.5, rate: 1.3 });
        this.sweep(t, 0.6, 5200, 480, { gain: 0.1 * g, q: 1.5, attack: 0.03 });
        this.shimmer(t + 0.1, 1.6, 990, 0.03 * g);
        break;
    }
  }

  /**
   * 7 Dec 2026 (the owner: the glyphs "should slow down when appearing and when closing backed with hud sci-fi sound
   * effects"): a glyph closing: a HUD power-down, a falling filtered sweep and two soft data blips, a fading shimmer.
   */
  glyphClose(kind: 1 | 2 | 3 | 4, near: number): void {
    if (near <= 0.02) return;
    if (this.sample(`glyph-close`, 0.6 * near, 1)) return;
    if (this.busy(VOICE_CAP - 12)) return;
    const t = this.now;
    const g = Math.min(1, near);
    const f = kind === 2 ? 1.25 : kind === 3 ? 0.8 : 1;
    this.sweep(t, 1.4, 3600 * f, 260 * f, { gain: 0.07 * g, q: 3, attack: 0.1 });
    this.whirl(330 * f, t, 1.5, { gain: 0.04 * g, to: 110 * f, rate: 22, rateTo: 5, type: "triangle", attack: 0.05 });
    this.tone(1320 * f, t + 0.05, 0.07, { type: "sine", gain: 0.05 * g });
    this.tone(990 * f, t + 0.2, 0.09, { type: "sine", gain: 0.045 * g });
    this.shimmer(t + 0.1, 1.3, 1760 * f, 0.018 * g);
  }

  /** A HUD sci-fi blip as a glyph starts to open (under its own sorcery): two rising data tones. */
  glyphOpen(near: number, delay = 0): void {
    if (near <= 0.02 || this.busy(VOICE_CAP - 10)) return;
    const t = this.now + delay;
    const g = Math.min(1, near);
    this.tone(880, t, 0.06, { type: "sine", gain: 0.05 * g });
    this.tone(1320, t + 0.09, 0.08, { type: "sine", gain: 0.05 * g });
    this.sweep(t, 0.9, 240, 2600, { gain: 0.05 * g, q: 3, attack: 0.6 });
  }

  /** Sparks spat off a glyph where something struck it: a short sharp crackle. */
  glyphSpark(near: number): void {
    if (near <= 0.05 || this.busy(VOICE_CAP - 8)) return;
    const t = this.now;
    this.crackle(t, 0.38, { gain: 0.2 * near, freq: 4800, swell: 0.01, rate: 1.4 });
    this.noise(t, 0.025, { gain: 0.1 * near, freq: 6000, type: "highpass" });
  }

  /** One of the 25 cinematic sounds (CINE): `near` 0–1 for the ones out in the world. */
  cine(name: Cine, near = 1): void {
    if (near <= 0.02) return;
    if (this.sample(`cine-${name}`, 0.8 * near)) return;
    if (this.busy(VOICE_CAP - 10)) return;
    const t = this.now;
    const g = Math.min(1, near);
    switch (name) {
      case "braam": // The match is on: the trailer horn, a sub hit under it.
        this.brass(55, t, 2.6, { gain: 0.16 * g, open: 1400, attack: 0.06 });
        this.brass(82.4, t, 2.2, { gain: 0.08 * g, open: 1100, attack: 0.08 });
        this.tone(48, t, 1.4, { type: "sine", gain: 0.4 * g, to: 30 });
        this.noise(t, 0.06, { gain: 0.2 * g, freq: 1800, type: "highpass" });
        break;
      case "riser": // The circle starts closing: a long climb to a cut.
        this.sweep(t, 2.6, 260, 7000, { gain: 0.09 * g, q: 3, attack: 2.5 });
        this.whirl(110, t, 2.6, { gain: 0.05 * g, to: 880, rate: 5, rateTo: 24, attack: 2.4 });
        break;
      case "final-circle": // The last circle: a low stab and a ticking pulse under it.
        this.brass(41, t, 1.8, { gain: 0.18 * g, open: 700, attack: 0.03 });
        this.tone(40, t, 1.2, { type: "sine", gain: 0.45 * g, to: 28 });
        for (let k = 0; k < 6; k++) this.noise(t + 0.4 + k * 0.25, 0.03, { gain: 0.06 * g, freq: 3800, type: "bandpass" });
        break;
      case "hit": // Your kill: a weighty boom with a whip of air.
        this.tone(62, t, 0.55, { type: "sine", gain: 0.4 * g, to: 34 });
        this.noise(t, 0.05, { gain: 0.16 * g, freq: 2200, type: "highpass" });
        this.sweep(t, 0.35, 2400, 400, { gain: 0.06 * g, q: 1.6, attack: 0.02 });
        break;
      case "kill-head": // Your headshot kill: the boom and a cold metal ring.
        this.tone(62, t, 0.55, { type: "sine", gain: 0.4 * g, to: 34 });
        this.noise(t, 0.04, { gain: 0.18 * g, freq: 3200, type: "highpass" });
        this.shimmer(t + 0.02, 0.9, 2093, 0.03 * g);
        break;
      case "multi": // Two or three quick kills: the boom and a rising stab.
        this.tone(58, t, 0.6, { type: "sine", gain: 0.4 * g, to: 32 });
        this.brass(110, t, 0.8, { gain: 0.08 * g, open: 2200, attack: 0.02, to: 165 });
        this.brass(164.8, t + 0.06, 0.7, { gain: 0.06 * g, open: 2600, attack: 0.02, to: 220 });
        break;
      case "streak": // Four and more: a bigger stab, the air torn.
        this.tone(50, t, 0.9, { type: "sine", gain: 0.5 * g, to: 28 });
        this.brass(73.4, t, 1.4, { gain: 0.14 * g, open: 2400, attack: 0.03 });
        this.brass(110, t, 1.2, { gain: 0.1 * g, open: 2800, attack: 0.03 });
        this.sweep(t, 0.8, 6000, 300, { gain: 0.08 * g, q: 1.2, attack: 0.03 });
        break;
      case "first-blood": // The match's first kill (yours): a struck gong.
        this.shimmer(t, 2.4, 196, 0.08 * g);
        this.tone(49, t, 1.0, { type: "sine", gain: 0.35 * g, to: 36 });
        break;
      case "armor-break": // Their armour gives: plates crack and a spray of shards.
        this.noise(t, 0.06, { gain: 0.22 * g, freq: 3000, type: "highpass" });
        this.crackle(t, 0.45, { gain: 0.24 * g, freq: 5200, swell: 0.01, rate: 1.6 });
        this.tone(1250, t, 0.25, { type: "triangle", gain: 0.04 * g, to: 700 });
        this.tone(1870, t + 0.01, 0.2, { type: "triangle", gain: 0.03 * g, to: 1100 });
        break;
      case "down": // You're out: the world drops away under you.
        this.tone(90, t, 2.2, { type: "sine", gain: 0.42 * g, to: 24 });
        this.sweep(t, 1.6, 2600, 120, { gain: 0.08 * g, q: 1.2, attack: 0.1 });
        this.brass(36.7, t + 0.05, 2.4, { gain: 0.1 * g, open: 400, attack: 0.3, to: 30 });
        break;
      case "triumph": // You won: a major horn chord over a boom, a bowl ringing out.
        this.tone(45, t, 1.6, { type: "sine", gain: 0.45 * g, to: 30 });
        for (const f of [98, 123.5, 146.8, 196]) this.brass(f, t, 3.2, { gain: 0.06 * g, open: 2600, attack: 0.25 });
        this.shimmer(t + 0.25, 3, 784, 0.03 * g);
        break;
      case "doom": // Someone else won: a low minor horn falling.
        for (const f of [55, 65.4, 82.4]) this.brass(f, t, 3, { gain: 0.07 * g, open: 700, attack: 0.3, to: f * 0.89 });
        this.tone(40, t, 1.5, { type: "sine", gain: 0.3 * g, to: 26 });
        break;
      case "air": // Dropping in from the sky: wind roaring past.
        this.sweep(t, 2.6, 300, 1400, { gain: 0.12 * g, q: 0.8, attack: 0.9 });
        this.sweep(t + 0.2, 2.2, 900, 3400, { gain: 0.05 * g, q: 1.5, attack: 1.2 });
        break;
      case "touchdown": // The landing: a heavy boom and dust hissing out.
        this.tone(58, t, 0.9, { type: "sine", gain: 0.55 * g, to: 26 });
        this.noise(t, 0.1, { gain: 0.2 * g, freq: 500, type: "lowpass" });
        this.noise(t + 0.03, 0.9, { gain: 0.06 * g, freq: 1600, type: "bandpass" });
        break;
      case "portal-in": // Into a portal: a reversed swell sucked shut.
        this.sweep(t, 1.1, 600, 6000, { gain: 0.1 * g, q: 3, attack: 1.05 });
        this.whirl(140, t, 1.1, { gain: 0.06 * g, to: 560, rate: 6, rateTo: 30, attack: 1.0 });
        this.tone(70, t + 1.05, 0.5, { type: "sine", gain: 0.3 * g, to: 36 });
        break;
      case "portal-out": // Out the other side: a soft thump and air spilling out.
        this.tone(64, t, 0.6, { type: "sine", gain: 0.32 * g, to: 38 });
        this.sweep(t, 1.0, 5000, 400, { gain: 0.08 * g, q: 1.4, attack: 0.04 });
        this.shimmer(t + 0.05, 1.2, 1175, 0.024 * g);
        break;
      case "reveal": // A treasure found: a glittering swell.
        this.sweep(t, 1.2, 1200, 8000, { gain: 0.05 * g, q: 4, attack: 1 });
        for (let k = 0; k < 6; k++) this.tone(1568 * Math.pow(1.122, k), t + 0.5 + k * 0.06, 0.6, { type: "sine", gain: 0.025 * g, attack: 0.005 });
        this.shimmer(t + 0.9, 1.6, 1046, 0.026 * g);
        break;
      case "last-two": // The final two: one heavy heartbeat under a held horn.
        this.tone(52, t, 0.3, { type: "sine", gain: 0.45 * g, to: 38 });
        this.tone(52, t + 0.32, 0.3, { type: "sine", gain: 0.34 * g, to: 38 });
        this.brass(61.7, t + 0.1, 2.6, { gain: 0.08 * g, open: 600, attack: 0.8 });
        break;
      case "low-hp": // You're nearly gone: a muffled thump and your ears ringing.
        this.tone(45, t, 0.5, { type: "sine", gain: 0.4 * g, to: 30 });
        this.tone(3520, t, 1.8, { type: "sine", gain: 0.012 * g, attack: 0.05 });
        break;
      case "ads": // Up to the sights: a cloth rustle and the stock against your cheek.
        this.noise(t, 0.12, { gain: 0.05 * g, freq: 1500, type: "bandpass" });
        this.noise(t + 0.08, 0.03, { gain: 0.05 * g, freq: 800, type: "bandpass" });
        break;
      case "swap": // A gun swapped: a whip of cloth and the metal settling.
        this.sweep(t, 0.22, 900, 2600, { gain: 0.06 * g, q: 1.4, attack: 0.12 });
        this.noise(t + 0.2, 0.04, { gain: 0.08 * g, freq: 2800, type: "bandpass" });
        this.tone(1900, t + 0.2, 0.06, { type: "triangle", gain: 0.03 * g });
        break;
      case "slide": // A quick dodge: a scrape and a rush.
        this.noise(t, 0.45, { gain: 0.08 * g, freq: 700, type: "bandpass" });
        this.sweep(t, 0.4, 2000, 600, { gain: 0.05 * g, q: 1.2, attack: 0.05 });
        break;
      case "airdrop": // A supply drop called in: a far drone passing over and a thump.
        this.whirl(70, t, 3.2, { gain: 0.07 * g, to: 58, rate: 18, rateTo: 14, attack: 1.4 });
        this.sweep(t, 3.2, 400, 900, { gain: 0.04 * g, q: 1, attack: 1.6 });
        break;
      case "ui-whoosh": // A menu opens over the game: an airy whoosh.
        this.sweep(t, 0.3, 700, 3000, { gain: 0.05 * g, q: 1.2, attack: 0.18 });
        break;
      case "results": // The results slam in.
        this.tone(55, t, 0.8, { type: "sine", gain: 0.4 * g, to: 30 });
        this.noise(t, 0.08, { gain: 0.18 * g, freq: 1400, type: "highpass" });
        this.brass(110, t, 1.2, { gain: 0.06 * g, open: 1600, attack: 0.02 });
        break;
    }
  }

}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}
