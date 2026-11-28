// v9: the drop-in folder (custom-assets/, see its README). Any file dropped into
// custom-assets/<kind>/ replaces (or adds) the game's asset of the same name, with
// no source change: music/lobby.mp3 is the lobby track, sfx/gun-rifle.wav the rifle,
// pictures/lobby-bg.jpg the lobby's backdrop, voice/enemy_down.mp3 that line.
//
// How it works (no runtime cost: the game reads one small table):
//  - at build, each file is emitted as assets/custom/<kind>/<name>-<content hash>.<ext>,
//    so a changed file gets a new address and no phone or CDN serves the old one;
//  - the virtual module "virtual:custom-assets" holds { kind: { name: url } };
//  - in dev, /custom/<kind>/<file> is served straight from the folder (restart vite to
//    pick up a new file; a replaced file shows on reload);
//  - the EMILGO app's single file never inlines media: its table points at the site
//    (same hashes, same HEAD), like the music already does.
// Builds run from `git archive HEAD`: commit the files, then deploy.

import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import type { Plugin } from "vite";

export const CUSTOM_KINDS = {
  music: [".mp3", ".m4a", ".ogg", ".wav", ".aac", ".flac"],
  sfx: [".mp3", ".m4a", ".ogg", ".opus", ".wav"],
  voice: [".mp3", ".m4a", ".ogg", ".wav"],
  pictures: [".png", ".jpg", ".jpeg", ".webp", ".svg"],
} as const;
type Kind = keyof typeof CUSTOM_KINDS;

const TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

const ID = "virtual:custom-assets";
const RID = "\0" + ID;

interface Found {
  kind: Kind;
  name: string;
  file: string;
}

function scan(dir: string): Found[] {
  const out: Found[] = [];
  for (const kind of Object.keys(CUSTOM_KINDS) as Kind[]) {
    const sub = join(dir, kind);
    if (!existsSync(sub)) continue;
    for (const f of readdirSync(sub).sort()) {
      const ext = extname(f).toLowerCase();
      if (
        f.startsWith(".") ||
        !(CUSTOM_KINDS[kind] as readonly string[]).includes(ext)
      )
        continue;
      const file = join(sub, f);
      if (!statSync(file).isFile()) continue;
      out.push({ kind, name: f.slice(0, -ext.length), file });
    }
  }
  return out;
}

/** `siteBase`: where the EMILGO app's copy finds them (the game's site). */
export function customAssets(opts: {
  emilgo: boolean;
  siteBase: string;
  dir: string;
}): Plugin {
  const dir = resolve(process.env.CUSTOM_ASSET_DIR ?? opts.dir);
  let dev = false;
  const bootArt = (): string | null => {
    const pic = scan(dir).find((f) => f.kind === "pictures" && ["welcome", "lobby-bg", "biome-harbour"].includes(f.name));
    if (!pic) return null;
    const ext = extname(pic.file).toLowerCase();
    if (dev) return `/custom/pictures/${encodeURIComponent(pic.name + ext)}`;
    const hash = createHash("sha256").update(readFileSync(pic.file)).digest("hex").slice(0, 10);
    const path = `assets/custom/pictures/${pic.name.replace(/[^\w.-]/g, "_")}-${hash}${ext}`;
    return opts.emilgo ? opts.siteBase + path : `./${path}`;
  };
  return {
    name: "lootline-custom-assets",
    configResolved(c) {
      dev = c.command === "serve";
    },
    resolveId(id) {
      return id === ID ? RID : null;
    },
    load(id) {
      if (id !== RID) return null;
      const table: Record<Kind, Record<string, string>> = {
        music: {},
        sfx: {},
        voice: {},
        pictures: {},
      };
      for (const f of scan(dir)) {
        const ext = extname(f.file).toLowerCase();
        if (dev) {
          table[f.kind][f.name] =
            `/custom/${f.kind}/${encodeURIComponent(f.name + ext)}?v=${statSync(f.file).mtimeMs | 0}`;
          continue;
        }
        const data = readFileSync(f.file);
        const hash = createHash("sha256")
          .update(data)
          .digest("hex")
          .slice(0, 10);
        const path = `assets/custom/${f.kind}/${f.name.replace(/[^\w.-]/g, "_")}-${hash}${ext}`;
        if (opts.emilgo) {
          table[f.kind][f.name] = opts.siteBase + path;
        } else {
          this.emitFile({ type: "asset", fileName: path, source: data });
          table[f.kind][f.name] = path;
        }
      }
      // Relative paths resolve against the page (the site may live under a sub-path).
      return `const t = ${JSON.stringify(table)};\nconst base = import.meta.env.BASE_URL;\nfor (const k in t) for (const n in t[k]) { const u = t[k][n]; if (!/^(https?:)?\\/\\//.test(u) && !u.startsWith("/")) t[k][n] = base + u; }\nexport default t;\n`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0]);
        if (!url.startsWith("/custom/")) return next();
        const file = normalize(join(dir, url.slice("/custom/".length)));
        if (
          !file.startsWith(dir) ||
          !existsSync(file) ||
          !statSync(file).isFile()
        )
          return next();
        res.setHeader(
          "Content-Type",
          TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        );
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Content-Length", String(statSync(file).size));
        createReadStream(file).pipe(res);
      });
    },
    // The boot screen's art: pictures/welcome (or lobby-bg, biome-harbour) when there is one.
    transformIndexHtml(html) {
      const url = bootArt();
      return url && dev ? html.replace('url("/concepts/img/biome-harbour.jpg")', `url("${url}")`) : html;
    },
    // In a build Vite fills the default's hashed address in late: swap it here, once it's there.
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const url = bootArt();
        if (!url) return;
        for (const item of Object.values(bundle)) {
          if (item.type === "asset" && item.fileName.endsWith(".html")) {
            item.source = String(item.source).replace(/url\("[^"]*biome-harbour[^"]*\.jpg"\)/, `url("${url}")`);
          }
        }
      },
    },
  };
}
