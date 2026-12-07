// v11 (the owner: "show a loading container when the game is loading, like when a player changes their graphics ...
// so they don't think the game has frozen"): one loading container for the whole game, in the field-kit HUD's look
// (dark panel, olive edge, amber, mono type).
//
//   panel   show(label) … the returned done(): a panel in the middle of the screen with a turning ring, the label and
//           the assets still coming ("Loading assets · 7 of 12"); it stays at least MIN_MS and until nothing is left
//           in flight, so it never blinks. Shown BEFORE the heavy work starts (two frames: it's on screen first).
//   chip    while assets stream in on their own (the world's models as you near them, a scan's finer level), a small
//           chip under the compass and objective (v11: it sat on the objective line), after CHIP_AFTER ms of it
//           (short loads show nothing).
//
// What counts as loading: the game's own fetches of assets (models, textures, atlases, sounds), counted by wrapping
// fetch once; a wave's numbers start again once nothing is in flight.

const ASSET = /\.(glb|gltf|ktx2|bin|webp|png|jpe?g|json|mp3|ogg|m4a|wav|hdr)(\?|#|$)/i;
const MIN_MS = 700;
const CHIP_AFTER = 600;

let inflight = 0;
let started = 0;
let finished = 0;
let el: HTMLDivElement | null = null;
let panels = 0;
let label = "";
let busySince = 0;
let tick = 0;

function css(): void {
  if (document.getElementById("busy-css")) return;
  const s = document.createElement("style");
  s.id = "busy-css";
  s.textContent = `
.busy { position: fixed; left: 50%; z-index: 9000; pointer-events: none; transform: translateX(-50%); font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; color: #f2e6c9; opacity: 0; transition: opacity 0.18s; }
.busy.on { opacity: 1; }
.busy .bx { display: flex; align-items: center; gap: 12px; background: rgba(20, 21, 15, 0.9); border: 1px solid #6b6a52; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.5), 0 3px 0 rgba(0, 0, 0, 0.4); position: relative; }
.busy .bx::before, .busy .bx::after { content: ""; position: absolute; width: 8px; height: 8px; border: 2px solid #ffb23a; }
.busy .bx::before { left: -1px; top: -1px; border-right: 0; border-bottom: 0; }
.busy .bx::after { right: -1px; bottom: -1px; border-left: 0; border-top: 0; }
.busy .ring { flex: none; border-radius: 50%; border: 2px solid rgba(255, 178, 58, 0.18); border-top-color: #ffb23a; border-right-color: #ffb23a; animation: busy-turn 0.8s linear infinite; }
.busy .t { font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #ffb23a; }
.busy .s { letter-spacing: 0.06em; color: #c4bfa6; }
.busy .bar { height: 3px; background: rgba(255, 178, 58, 0.15); margin-top: 6px; overflow: hidden; }
.busy .bar b { display: block; height: 100%; width: 0; background: #ffb23a; transition: width 0.25s; }
.busy.big { top: 50%; transform: translate(-50%, -50%); }
.busy.big .bx { padding: 16px 22px 14px 18px; min-width: 250px; }
.busy.big .ring { width: 30px; height: 30px; }
.busy.big .t { font-size: 13px; }
.busy.big .s { font-size: 11px; margin-top: 3px; }
.busy.small { top: calc(env(safe-area-inset-top, 0px) + 88px); }
.busy.small .bx { padding: 5px 10px 5px 8px; gap: 8px; }
.busy.small .ring { width: 12px; height: 12px; border-width: 2px; }
.busy.small .t { font-size: 10px; }
.busy.small .s, .busy.small .bar { display: none; }
@keyframes busy-turn { to { transform: rotate(360deg); } }
`;
  document.head.appendChild(s);
}

function ensure(): HTMLDivElement {
  if (el) return el;
  css();
  el = document.createElement("div");
  el.className = "busy small";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.innerHTML = `<div class="bx"><i class="ring"></i><div><div class="t"></div><div class="s"></div><div class="bar"><b></b></div></div></div>`;
  document.body.appendChild(el);
  return el;
}

function paint(): void {
  const e = ensure();
  const now = performance.now();
  if (inflight > 0 && !busySince) busySince = now;
  if (inflight === 0) busySince = 0;
  const chip = !panels && inflight > 0 && now - busySince > CHIP_AFTER;
  const on = panels > 0 || chip;
  e.classList.toggle("on", on);
  e.classList.toggle("big", panels > 0);
  e.classList.toggle("small", panels === 0);
  if (on) {
    (e.querySelector(".t") as HTMLElement).textContent = panels > 0 ? label : "Loading assets";
    const s = e.querySelector(".s") as HTMLElement;
    s.textContent = started > 0 && inflight > 0 ? `Loading assets · ${finished} of ${started}` : "Getting ready";
    (e.querySelector(".bar b") as HTMLElement).style.width = `${started > 0 ? Math.round((finished / started) * 100) : 100}%`;
  }
  if (on || inflight > 0) {
    if (!tick) tick = window.setInterval(paint, 150);
  } else if (tick) {
    clearInterval(tick);
    tick = 0;
  }
}

/** Count the game's asset fetches (once, at boot). */
export function watchLoads(): void {
  const w = window as unknown as { fetch: typeof fetch; __busyWatch?: boolean };
  if (w.__busyWatch || typeof w.fetch !== "function") return;
  w.__busyWatch = true;
  const real = w.fetch.bind(window);
  w.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!ASSET.test(url)) return real(input, init);
    if (inflight === 0) started = finished = 0;
    inflight++;
    started++;
    paint();
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      inflight = Math.max(0, inflight - 1);
      finished++;
      paint();
    };
    return real(input, init).then(
      (r) => {
        // The body is the load: done once its reader settles (no second copy of it), or after a while if nobody reads it.
        for (const k of ["arrayBuffer", "json", "blob", "text"] as const) {
          const read = r[k].bind(r) as () => Promise<unknown>;
          (r as unknown as Record<string, () => Promise<unknown>>)[k] = () => read().finally(done);
        }
        // v11 (P4: the chip stayed on): three.js reads a model's body as a stream (for its progress), never through
        // the calls above, so each model counted as loading for the whole wait below: done at the stream's end too.
        const body = r.body;
        if (body && typeof body.getReader === "function") {
          const get = body.getReader.bind(body) as () => ReadableStreamDefaultReader<Uint8Array>;
          try {
            Object.defineProperty(body, "getReader", {
              configurable: true,
              value: () => {
                const rd = get();
                const read = rd.read.bind(rd);
                rd.read = () =>
                  read().then(
                    (x) => {
                      if (x.done) done();
                      return x;
                    },
                    (e: unknown) => {
                      done();
                      throw e;
                    },
                  );
                return rd;
              },
            });
          } catch {
            // (a browser that won't let it be wrapped: the wait below still ends it)
          }
        }
        setTimeout(done, 12000);
        return r;
      },
      (err) => {
        done();
        throw err;
      },
    );
  };
}

/**
 * The panel, with `text` (e.g. "Applying graphics"), before heavy work: `run` goes after the panel is on screen;
 * the panel stays at least MIN_MS and until the assets it set off are in.
 */
export function busyWhile(text: string, run: () => void | Promise<unknown>): void {
  panels++;
  label = text;
  paint();
  const t0 = performance.now();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      let after: Promise<unknown> | void = undefined;
      let pending = false;
      try {
        after = run();
      } finally {
        // v11: a change that returns a promise (shaders compiling in the background) keeps the panel up until it's done.
        if (after) {
          pending = true;
          void after.catch(() => {}).finally(() => void (pending = false));
        }
        const wait = () => {
          if (performance.now() - t0 < MIN_MS || inflight > 0 || pending) {
            // Never stuck: 25 s at most.
            if (performance.now() - t0 < 25000) return void setTimeout(wait, 120);
          }
          panels = Math.max(0, panels - 1);
          paint();
        };
        setTimeout(wait, 120);
      }
    }),
  );
}
