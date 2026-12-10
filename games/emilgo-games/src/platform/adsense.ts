// Google AdSense H5 Games Ads (the Ad Placement API) for the game's own web site.
//
// Loaded from code, not from a tag in index.html, because the same build also runs framed in Lagos Life, where
// outside advertising and third-party tracking are not allowed (Developer Agreement 4(f), 4(g)). So: plain web
// only, never framed, never in the EMILGO app's copy. The ad before a store purchase (src/ui/interstitial.ts)
// finds `window.adBreak` by itself once this has run.
//
// `?adtest` in the address turns on Google's test ads (data-adbreak-test), for checking the flow before approval.

import type { Host } from "./types";

/** The owner's AdSense publisher id (AdSense → Account → Settings). */
export const ADSENSE_CLIENT = "ca-pub-9635573087367110";

type AdsWindow = Window & {
  adsbygoogle?: unknown[];
  adBreak?: (o: unknown) => void;
  adConfig?: (o: unknown) => void;
};

export function loadAdSense(host: Host): void {
  if (host.kind !== "web" || window.parent !== window) return;
  const w = window as AdsWindow;
  if (w.adBreak) return;
  try {
    const s = document.createElement("script");
    s.async = true;
    s.crossOrigin = "anonymous";
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
    // Google's own cap between full-screen ads; the game only ever offers one before a purchase.
    s.setAttribute("data-ad-frequency-hint", "60s");
    if (new URLSearchParams(location.search).has("adtest")) s.setAttribute("data-adbreak-test", "on");
    document.head.appendChild(s);
    w.adsbygoogle = w.adsbygoogle || [];
    const push = (o: unknown) => {
      w.adsbygoogle!.push(o);
    };
    w.adBreak = push;
    w.adConfig = push;
    w.adConfig({ preloadAdBreaks: "on", sound: "on" });
  } catch {
    // No ads is fine: the house ad covers it.
  }
}
