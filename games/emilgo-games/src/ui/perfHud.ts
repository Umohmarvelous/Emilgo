// 8 Dec 2026 (C7/C12, the owner: "test the game in [the simulator] and make sure it does not lag ... I notice some lag
// while playing"): a small readout of how the frames are going, for testing on a phone or the simulator. Open the
// game with ?perf in its address (it stays on for that browser until ?perf=0):
//
//   fps        frames a second over the last half second        worst   the longest frame in it (a hitch)
//   js         our own update and draw, per frame (ms)          gpu?    the rest of the frame (waiting on the GPU)
//   draws      draw calls a frame        tris   triangles      px      the pixel ratio the governor has picked
//
// Nothing runs without it: one check per frame.

const KEY = "lootline.perf";

function wanted(): boolean {
  if (__HOST_BUILD__ === "playgama") return false;
  try {
    const q = new URLSearchParams(location.search).get("perf");
    if (q !== null) {
      if (q === "0") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, "1");
      return q !== "0";
    }
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export class PerfHud {
  readonly on = wanted();
  private el: HTMLDivElement | null = null;
  private n = 0;
  private t = 0;
  private js = 0;
  private worst = 0;

  constructor(parent: HTMLElement) {
    if (!this.on) return;
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 2px);transform:translateX(-50%);z-index:99999;" +
      "font:600 10px/1.3 ui-monospace,Menlo,monospace;color:#d8ffd8;background:rgba(0,0,0,.62);padding:2px 7px;" +
      "border-radius:6px;pointer-events:none;white-space:pre";
    parent.append(el);
    this.el = el;
  }

  /** One frame: its interval and our own work (ms); what the renderer drew; the pixel ratio. */
  frame(intervalMs: number, workMs: number, info: { calls: number; triangles: number }, ratio: number, tier: string): void {
    if (!this.el) return;
    this.n++;
    this.t += intervalMs;
    this.js += workMs;
    if (intervalMs > this.worst) this.worst = intervalMs;
    if (this.t < 500) return;
    const fps = (this.n * 1000) / this.t;
    const js = this.js / this.n;
    const avg = this.t / this.n;
    this.el.textContent =
      `${fps.toFixed(0)} fps  worst ${this.worst.toFixed(0)}ms  js ${js.toFixed(1)}ms  gpu? ${Math.max(0, avg - js).toFixed(1)}ms  ` +
      `draws ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k  px ${ratio.toFixed(2)}  ${tier}`;
    this.n = 0;
    this.t = 0;
    this.js = 0;
    this.worst = 0;
  }
}
