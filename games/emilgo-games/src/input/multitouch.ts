// 8 Dec 2026 (the owner: "running like CODM where i can be running and still be able to press any button in the game
// screen like the jump, sprint, map, and other buttons"). A phone's browser makes a `click` only from a single-finger
// tap: with the left thumb on the move stick, a tap on the map, the backpack, pause or any other button wired to
// `click` did nothing at all (iOS) or nothing reliably (Android). The controls' own buttons (jump, sprint, fire...)
// act on pointerdown and were never affected.
//
// Here, for the whole page: a touch that lands on a button while another finger is already down, and lifts on the
// same button without travelling, clicks it. If the browser also sends its own click for that tap (some do), that
// one is swallowed, so nothing fires twice.

const SELECTOR = "button, [role=button], a[href], .bigmap, [data-tap]";
/** A tap: lifted within this long, this close to where it landed. */
const TAP_MS = 700;
const TAP_PX = 14;
/** The browser's own click for a tap already clicked here, within this long: dropped. */
const ECHO_MS = 450;

interface Tap {
  el: HTMLElement;
  x: number;
  y: number;
  t: number;
}

export function installMultiTouchClicks(doc: Document = document): void {
  const down = new Set<number>();
  const taps = new Map<number, Tap>();
  const clicked = new WeakMap<HTMLElement, number>();

  doc.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType !== "touch") return;
      const others = down.size > 0;
      down.add(e.pointerId);
      if (!others) return;
      const el = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
      // (A control that acts on the press itself (jump, sprint, fire...) has no click listener: the click is harmless.)
      if (!el || (el as HTMLButtonElement).disabled) return;
      taps.set(e.pointerId, { el, x: e.clientX, y: e.clientY, t: performance.now() });
    },
    true,
  );

  const up = (e: PointerEvent): void => {
    if (e.pointerType !== "touch") return;
    down.delete(e.pointerId);
    const tap = taps.get(e.pointerId);
    if (!tap) return;
    taps.delete(e.pointerId);
    if (e.type !== "pointerup") return;
    if (performance.now() - tap.t > TAP_MS || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_PX) return;
    const at = doc.elementFromPoint(e.clientX, e.clientY);
    if (!at || !tap.el.contains(at) || !tap.el.isConnected) return;
    clicked.set(tap.el, performance.now());
    // (Where the finger was: the full map picks a region by it.)
    tap.el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY }));
  };
  doc.addEventListener("pointerup", up, true);
  doc.addEventListener("pointercancel", up, true);

  doc.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted) return;
      const el = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
      const at = el && clicked.get(el);
      if (at && performance.now() - at < ECHO_MS) {
        clicked.delete(el);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
}
