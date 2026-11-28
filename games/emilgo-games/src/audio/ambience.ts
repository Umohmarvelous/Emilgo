// v9 (the owner: "subtle background/atmosphere audio playing at all times ... directional wind blowing,
// rustling leaves that shift direction randomly, and occasional subtle distant activities ... a subconscious
// layer"): one bed under everything, on the ambience bus (sound.ts: 180 Hz – 6.5 kHz, far below the music).
//
//   wind     a looped brown-noise buffer through a band-pass whose centre, loudness and side drift slowly
//            (a gust every few seconds, the direction wandering across the stereo field)
//   leaves   short rustles, each from its own side, more of them in a gust
//   distant  every 9–24 s, far away and quiet: a bird's call, a metal creak, a dog, a gate
//
// Cost: one looping source, three filters and a panner live; each rustle or call is a handful of nodes that
// disconnect themselves when they end. One 400 ms timer drives it; hidden tabs stop it with the context.

const TICK_MS = 400;

export class Ambience {
  private src: AudioBufferSourceNode | null = null;
  private band: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private pan: StereoPannerNode | null = null;
  private timer = 0;
  private gust = 0;
  private side = 0;
  private nextGust = 0;
  private nextCall = 0;
  private noise: AudioBuffer | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
  ) {}

  start(): void {
    if (this.src) return;
    const c = this.ctx;
    const n = c.sampleRate * 3;
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      // Brown noise: the wind's body is low and soft, not a hiss.
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    // Ends meet without a click.
    for (let i = 0; i < 2000; i++) d[n - 1 - i] = d[n - 1 - i] * (i / 2000) + d[i] * (1 - i / 2000);
    this.noise = buf;
    this.src = c.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;
    this.band = c.createBiquadFilter();
    this.band.type = "bandpass";
    this.band.frequency.value = 420;
    this.band.Q.value = 0.6;
    this.gain = c.createGain();
    this.gain.gain.value = 0.0001;
    this.pan = c.createStereoPanner();
    this.src.connect(this.band).connect(this.gain).connect(this.pan).connect(this.out);
    this.src.start();
    this.gain.gain.setTargetAtTime(0.35, c.currentTime, 2);
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
    try {
      this.src?.stop();
    } catch {
      /* never started */
    }
    for (const node of [this.src, this.band, this.gain, this.pan]) node?.disconnect();
    this.src = this.band = this.gain = this.pan = null;
  }

  private tick(): void {
    const c = this.ctx;
    if (!this.band || !this.gain || !this.pan || c.state !== "running") return;
    const t = c.currentTime;
    // A gust now and then: louder, higher, swinging to a new side.
    if (t >= this.nextGust) {
      this.gust = 0.4 + Math.random() * 0.6;
      this.side = Math.max(-0.85, Math.min(0.85, this.side + (Math.random() * 2 - 1) * 0.9));
      this.nextGust = t + 3 + Math.random() * 6;
    }
    this.gust *= 0.9;
    this.band.frequency.setTargetAtTime(320 + this.gust * 520 + Math.random() * 60, t, 1.2);
    this.gain.gain.setTargetAtTime(0.25 + this.gust * 0.45, t, 0.9);
    this.pan.pan.setTargetAtTime(this.side, t, 2.5);
    // Leaves: a rustle or two, more in a gust, from wherever.
    if (Math.random() < 0.25 + this.gust * 0.5) this.rustle(t + Math.random() * 0.3, Math.random() * 2 - 1, 0.05 + this.gust * 0.07);
    if (t >= this.nextCall) {
      if (this.nextCall > 0) this.distant(t);
      this.nextCall = t + 9 + Math.random() * 15;
    }
  }

  private rustle(at: number, side: number, level: number): void {
    const c = this.ctx;
    if (!this.noise) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 3 + Math.random() * 2;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 2600 + Math.random() * 2400;
    f.Q.value = 1.4;
    const g = c.createGain();
    const len = 0.25 + Math.random() * 0.5;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + len * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    const p = c.createStereoPanner();
    p.pan.value = side;
    src.connect(f).connect(g).connect(p).connect(this.out);
    src.onended = () => {
      g.disconnect();
      p.disconnect();
    };
    src.start(at, Math.random() * 2);
    src.stop(at + len + 0.05);
  }

  /** Something far off: a bird, a metal creak, a gate. Quiet, from one side, softened by distance. */
  private distant(t: number): void {
    const c = this.ctx;
    const side = (Math.random() * 2 - 1) * 0.9;
    const p = c.createStereoPanner();
    p.pan.value = side;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    lp.connect(p).connect(this.out);
    const kind = Math.random();
    const voices: OscillatorNode[] = [];
    const blip = (f0: number, f1: number, at: number, dur: number, level: number, type: OscillatorType) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f1, at + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(level, at + Math.min(0.04, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(lp);
      o.onended = () => g.disconnect();
      o.start(at);
      o.stop(at + dur + 0.02);
      voices.push(o);
    };
    if (kind < 0.55) {
      // A bird: two to four chirps.
      const n = 2 + Math.floor(Math.random() * 3);
      const base = 2200 + Math.random() * 1400;
      for (let k = 0; k < n; k++) blip(base, base * (1.25 + Math.random() * 0.3), t + k * (0.12 + Math.random() * 0.08), 0.08, 0.035, "sine");
    } else if (kind < 0.85) {
      // Metal creaking in the wind: a slow, rough slide.
      const f = 140 + Math.random() * 90;
      blip(f, f * (1.4 + Math.random() * 0.5), t, 0.9 + Math.random() * 0.8, 0.02, "sawtooth");
    } else {
      // A gate or a shutter far off: two dull knocks.
      blip(180, 90, t, 0.12, 0.05, "triangle");
      blip(160, 80, t + 0.22, 0.1, 0.035, "triangle");
    }
    // The shared filter and panner go when the last voice ends.
    const last = voices[voices.length - 1];
    if (last) {
      const end = last.onended;
      last.onended = (e) => {
        if (typeof end === "function") end.call(last, e);
        lp.disconnect();
        p.disconnect();
      };
    }
  }
}
