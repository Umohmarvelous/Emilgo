// The game's own pages, when SITE_DIR names a web build (the Fly image does:
// server/Dockerfile). Files are listed once at start: a request can only reach
// a listed file, and nothing here blocks the tick loop with disk calls.
// A neighbouring x.gz (made at image build) is sent to browsers that take gzip,
// so serving costs no CPU the matches need.

import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { extname, join, relative, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ktx2": "image/ktx2",
  ".hdr": "image/vnd.radiance",
  ".glb": "model/gltf-binary",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

// The same as public/_headers on the Cloudflare site, frame list included:
// Vatar's worlds may frame this copy too (Vatar docs, Quick start 02).
const SECURITY = {
  "Content-Security-Policy":
    "frame-ancestors https://vatarverse.com https://www.vatarverse.com https://lagoslife.app https://www.lagoslife.app https://naijalife.app https://www.naijalife.app https://lagoslife.eliysites.com",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

interface SiteFile {
  path: string;
  size: number;
  /** Size of path + ".gz", when that exists and is smaller. */
  gzSize: number | null;
}

function list(dir: string): Map<string, SiteFile> {
  const files = new Map<string, SiteFile>();
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && !entry.name.endsWith(".gz")) {
        const size = statSync(path).size;
        const gz = existsSync(`${path}.gz`) ? statSync(`${path}.gz`).size : null;
        files.set(`/${relative(dir, path).split(sep).join("/")}`, { path, size, gzSize: gz !== null && gz < size ? gz : null });
      }
    }
  };
  walk(dir);
  return files;
}

function cacheFor(url: string): string {
  if (url === "/index.html") return "no-cache";
  if (url.startsWith("/assets/")) return "public, max-age=31536000, immutable"; // hashed names
  return "public, max-age=604800";
}

/** Bytes to send for a Range header: null = the whole file, "bad" = can't satisfy. */
function rangeOf(header: string | undefined, size: number): { start: number; end: number } | "bad" | null {
  const m = header && /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? "bad" : { start, end };
}

/** A request handler that answers true when it served the request; null without a build at dir. */
export function loadSite(dir: string): ((req: IncomingMessage, res: ServerResponse) => boolean) | null {
  if (!existsSync(join(dir, "index.html"))) return null;
  const files = list(dir);

  return (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    let url: string;
    try {
      url = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      return false;
    }
    if (url === "/") url = "/index.html";
    const file = files.get(url);
    if (!file) return false;

    const headers: Record<string, string | number> = {
      ...SECURITY,
      "Content-Type": TYPES[extname(url)] ?? "application/octet-stream",
      "Cache-Control": cacheFor(url),
      "Accept-Ranges": "bytes",
      Vary: "Accept-Encoding",
    };

    const range = rangeOf(req.headers.range, file.size);
    if (range === "bad") {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${file.size}` }).end();
      return true;
    }

    // A range counts bytes of the file itself, so ranges skip the gzip copy.
    const gzip = !range && file.gzSize !== null && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    if (gzip) headers["Content-Encoding"] = "gzip";
    if (range) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${file.size}`;
    headers["Content-Length"] = range ? range.end - range.start + 1 : gzip ? file.gzSize! : file.size;
    res.writeHead(range ? 206 : 200, headers);

    if (req.method === "HEAD") {
      res.end();
      return true;
    }
    const stream = gzip ? createReadStream(`${file.path}.gz`) : createReadStream(file.path, range ?? undefined);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
    return true;
  };
}

// v11 (the owner: "anytime i put in the fly link it opens the game, yes but then switches the url to cloudflare"):
// an image built without the pages (SITE=0, for a slow uplink) used to send a page request on to SITE_URL with a 302,
// so the address bar ended up on the Cloudflare site. Now the page is fetched from SITE_URL and sent from here, so the
// browser stays on this server's address. The bytes pass through as they come (gzip/brotli kept, no decompression),
// and a redirect from the site keeps its path but drops the site's host.
const PASS = ["content-type", "content-length", "content-encoding", "cache-control", "etag", "last-modified", "content-range", "accept-ranges", "vary"];

export function mirrorSite(base: string): (req: IncomingMessage, res: ServerResponse) => boolean {
  const root = new URL(base);
  const get = root.protocol === "https:" ? httpsRequest : httpRequest;
  return (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    const headers: Record<string, string> = { host: root.host, "user-agent": "lootline-mirror" };
    for (const h of ["accept", "accept-encoding", "range", "if-none-match", "if-modified-since"]) {
      const v = req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    const up = get(
      { protocol: root.protocol, hostname: root.hostname, port: root.port || undefined, method: req.method, path: req.url ?? "/", headers, timeout: 20000 },
      (r) => {
        const out: Record<string, string | string[]> = { ...SECURITY };
        for (const h of PASS) {
          const v = r.headers[h];
          if (v !== undefined) out[h] = v;
        }
        const loc = r.headers.location;
        if (loc) {
          const u = new URL(loc, root);
          out.location = u.host === root.host ? u.pathname + u.search + u.hash : u.href;
        }
        res.writeHead(r.statusCode ?? 502, out);
        r.pipe(res);
      },
    );
    up.on("timeout", () => up.destroy(new Error("timeout")));
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "Cache-Control": "no-store" });
      res.end();
    });
    req.on("close", () => {
      if (!res.writableFinished) up.destroy();
    });
    up.end();
    return true;
  };
}
