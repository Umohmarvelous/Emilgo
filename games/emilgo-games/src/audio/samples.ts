// The sample layer (v4 Phase 8): recorded sounds from the asset CDN
// (tools/assets/sounds.mjs: CC0 only — Kenney's packs, Freesound's CC0, the
// Sonniss GDC bundles; never BBC Sound Effects), Opus at 48 kbps. A sample
// listed in the CDN's sfx/manifest.json takes over its synthesised sound
// (Sound.gunshot … and the world's loops, world.ts); with no CDN, offline, in
// the app or Lagos Life, everything stays synthesised as before.

// v4 rework: the site's own library (tools/audio/sfx.mjs, CC0 recordings) when no CDN is set; the
// EMILGO app's offline copy streams it from the game's site.
const LIB = __HOST_BUILD__ === "emilgo" ? "https://milgogames.pages.dev/lib" : `${import.meta.env.BASE_URL}lib`;
const base = ((import.meta.env.VITE_ASSET_CDN as string | undefined) ?? LIB).replace(/\/$/, "");
import { CUSTOM } from "../assets/custom";

/** Bumped when the library's sounds change under the same names (the site caches /lib for 30 days): E5, the owner's
 *  gunshots and the sci-fi rifle (tools/audio/owner-guns.mjs). */
const SFX_V = "e5";

const buffers = new Map<string, AudioBuffer>();
let started = false;

/** Fetch and decode the listed samples once (after the first tap: decoding needs the context). */
export function loadSamples(ctx: BaseAudioContext): void {
  if (started) return;
  started = true;
  // v9: the owner's drop-ins (custom-assets/sfx/) win over the library's sample of the same name.
  const custom = Object.entries(CUSTOM.sfx);
  for (const [name, url] of custom) {
    void fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((d) => ctx.decodeAudioData(d))
      .then((b) => buffers.set(name, b))
      .catch(() => {});
  }
  if (!base) return;
  void fetch(`${base}/sfx/manifest.json?v=${SFX_V}`)
    .then((r) => (r.ok ? r.json() : null))
    .then(async (m: { sounds?: Record<string, string> } | null) => {
      // v11: the menus' sounds first (a tap before its click had loaded played the made-up stand-in), then the rest,
      // four at a time (one at a time, the last of 60 came minutes in on a slow line).
      const list = Object.entries(m?.sounds ?? {}).filter(([name]) => !(name in CUSTOM.sfx));
      list.sort((a, b) => Number(b[0].startsWith("ui-")) - Number(a[0].startsWith("ui-")));
      let next = 0;
      const worker = async () => {
        while (next < list.length) {
          const [name, file] = list[next++];
          try {
            const data = await (await fetch(`${base}/sfx/${file}?v=${SFX_V}`)).arrayBuffer();
            if (!(name in CUSTOM.sfx)) buffers.set(name, await ctx.decodeAudioData(data));
          } catch {
            /* that one stays synthesised */
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    })
    .catch(() => {});
}

/** A loaded sample by name ("gun-rifle", "loop-turbine" …), or null. */
export function sampleBuffer(name: string): AudioBuffer | null {
  return buffers.get(name) ?? null;
}
