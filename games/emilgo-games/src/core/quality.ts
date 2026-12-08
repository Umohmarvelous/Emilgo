// Adaptive resolution. The single biggest lever on a phone GPU is how many
// pixels it shades, so instead of guessing a device class up front we start
// from a sane guess and let measured frame times move the render scale.
//
// Rule of thumb: drop fast (a stutter is felt at once), climb slowly (only
// after several calm seconds), never above 2× — past that nobody can see it.

export type QualityMode = "auto" | "saver" | "sharp";

const STEPS = [0.6, 0.75, 0.9, 1, 1.25, 1.5, 1.75, 2];

export class QualityGovernor {
  private idx: number;
  private maxIdx: number;
  /** The lowest step the scale may drop to (E6: Medium no lower than 0.9, High 1). */
  private minIdx = 0;
  private samples = 0;
  private total = 0;
  private work = 0;
  /** Asked before any change; false = not now (e.g. the eye is opening). */
  canApply: () => boolean = () => true;
  private pending = -1;
  private calm = 0;
  private mode: QualityMode = "auto";
  /** Decisions in a row late at the lowest resolution. */
  private lateAtFloor = 0;
  /**
   * v5: the screen blinked because the scale climbed, proved too much, dropped,
   * climbed again… every step re-makes the canvas. After a drop no climb for
   * this many decisions (about 1.5 s each), doubling each time, so it settles.
   */
  private wait = 0;
  private waitNext = 20;

  /** Struggling at the lowest resolution (three decisions running: a few seconds). */
  get struggling(): boolean {
    return this.lateAtFloor >= 3;
  }

  constructor(private readonly apply: (pixelRatio: number) => void) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.maxIdx = this.indexFor(dpr);
    this.idx = Math.min(this.maxIdx, this.indexFor(lowEnd() ? 1 : 1.5));
    this.apply(STEPS[this.idx]);
  }

  /** E6/E7 (8 Dec 2026 night): the tier's lowest pixel ratio. */
  setFloor(ratio: number): void {
    this.minIdx = Math.min(this.maxIdx, this.indexFor(ratio));
    if (this.idx < this.minIdx) {
      this.idx = this.minIdx;
      this.apply(STEPS[this.idx]);
    }
  }

  setMode(mode: QualityMode): void {
    this.mode = mode;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (mode === "saver") this.idx = this.indexFor(1);
    else if (mode === "sharp") this.idx = this.indexFor(dpr);
    this.maxIdx = this.indexFor(dpr);
    this.idx = Math.max(Math.min(this.minIdx, this.maxIdx), Math.min(this.idx, this.maxIdx));
    this.reset();
    this.apply(STEPS[this.idx]);
  }

  /**
   * Feed one frame: `intervalMs` render-to-render, `workMs` the time our own
   * update + render took, `targetMs` the frame time we're aiming for (16.7 at
   * 60 fps, 33.3 at 30). Judged against the TARGET, so a 30 fps menu is not
   * mistaken for a slow phone, and a 60 Hz phone can climb back up.
   *
   * Decides every 60 frames or 1.5 s, whichever comes first — a slow device
   * adapts in seconds, not after 90 slow frames.
   */
  sample(intervalMs: number, workMs: number, targetMs: number): void {
    if (this.mode !== "auto") return;
    this.total += intervalMs;
    this.work += workMs;
    if (++this.samples < 60 && this.total < 1500) return;

    const avg = this.total / this.samples;
    const busy = this.work / this.samples;
    this.samples = 0;
    this.total = 0;
    this.work = 0;

    let want = this.idx;
    // Already at the lowest resolution and still late: the tier is too heavy for
    // this phone (the session drops a tier between rounds, in Auto).
    if (avg > targetMs * 1.25 && this.idx <= this.minIdx && this.mode === "auto") this.lateAtFloor++;
    else if (avg <= targetMs * 1.1) this.lateAtFloor = 0;
    if (this.wait > 0) this.wait--;
    if (avg > targetMs * 1.25 && this.idx > this.minIdx) {
      want = this.idx - 1;
      this.calm = 0;
      this.wait = this.waitNext;
      this.waitNext = Math.min(320, this.waitNext * 2);
    } else if (this.wait <= 0 && avg <= targetMs * 1.1 && busy < targetMs * 0.45 && this.idx < this.maxIdx) {
      // Comfortably on time with room to spare, four windows running: one step up.
      if (++this.calm >= 4) {
        want = this.idx + 1;
        this.calm = 0;
      }
    } else {
      this.calm = 0;
    }
    if (want !== this.idx) this.pending = want;
    // A resolution change stalls the GPU for a moment: never while the eye opens or watches.
    if (this.pending >= 0 && this.canApply()) {
      this.idx = this.pending;
      this.pending = -1;
      this.apply(STEPS[this.idx]);
    }
  }

  reset(): void {
    this.samples = 0;
    this.total = 0;
    this.work = 0;
    this.calm = 0;
    this.pending = -1;
    this.lateAtFloor = 0;
  }

  private indexFor(ratio: number): number {
    let best = 0;
    for (let i = 0; i < STEPS.length; i++) if (STEPS[i] <= ratio + 1e-3) best = i;
    return best;
  }
}

/** Cheap device-class hint. Wrong guesses are corrected by sampling within seconds. */
export function lowEnd(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory ?? 4;
  // WebKit (Safari, every iOS browser, the app's iOS WebView) reports 4 cores
  // for anything under 8, so on Apple the count says nothing: an iPhone 16 reads 4.
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  return (!apple && cores <= 4) || mem <= 2;
}
