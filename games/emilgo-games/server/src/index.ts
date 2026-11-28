// EMILGO Games server: one process, one WebSocket endpoint, many rooms.
//
//   GET  /health         200 "ok"            (load balancer / uptime checks)
//   GET  /metrics        JSON counters        (rooms, players, tick cost)
//   POST /vatar-webhook  Lagos Life events    (signed; nudges only, never trusted alone)
//   GET  /reports        player reports       (Authorization: Bearer $ADMIN_TOKEN; off if unset)
//   POST /shop/claim     { session, purchaseId } → verify with Lagos Life, give once, deliver
//   POST /shop/owned     { session } → what this player owns + a signed ticket
//   (friends: presence.ts, over the WebSocket; nothing stored)
//   GET  /content/v1/manifest   this week's modes, signed (content.ts; 404 until CONTENT_SIGNING_KEY is set)
//   GET  /ads/v1/match?map=&host=   billboard ads for a match (ads.ts; refused for Lagos Life)
//   POST /ads/v1/seen    seconds each paid board was on screen (one report per feed; no player id)
//   WS   /               the game protocol    (src/net/protocol.ts)
//
// Every room is stepped by ONE fixed 60 Hz loop. A round is tiny — at most a
// dozen runners for about a minute — so a single core hosts thousands of them;
// scale out by running more processes behind a sticky load balancer (see the
// README). Nothing is stored: restart the process and every room is gone.
//
// Environment:
//   PORT              default 8787
//   GAMES_ORIGINS    comma-separated allowed Origin headers (unset = allow all)
//   MAX_PEERS         default 20000 connections per process
//   MAX_PER_IP        default 32 connections per address
//   TRUST_PROXY       "1" to read the client address from CF-Connecting-IP / X-Forwarded-For
//   LAG_GRACE_CAP     seconds; default NET.lagGraceCap. 0 only to prove the fairness test
//
// One node of many (v4 room directory, directory.ts; all four, or none):
//   DIRECTORY         the directory's address (https://…)
//   DIR_SECRET        the shared secret its heartbeats carry
//   NODE_URL          this node's public WebSocket address (wss://…)
//   SHARD             this node's letter (A–Z less I and O): its codes start with it
//   NODE_CAP          players it takes before the directory sends them elsewhere (default 2000)
//
// v6 max (3.12), the services split (SPEC-V6 "Microservices"); all optional, one node needs none:
//   REDIS_URL         redis:// or rediss://: what the nodes share (friends and direct messages across
//                     nodes, held messages, the weekly leaderboard). Unset: this process's memory
//   PROFILE_URL       the profile service (profileMain.ts, server/fly.profiles.toml), with
//   SERVICE_SECRET    its shared secret (16+ chars). Unset: profiles in DATA_DIR/profiles.db here
//   ANALYTICS_URL     where batched analytics go (NDJSON POST), with ANALYTICS_TOKEN. Unset: DATA_DIR/analytics-*.ndjson
//   COMMERCE_URL      v8 (B2): the commerce service (commerceMain.ts, server/fly.commerce.toml): the shop, the
//                     billboards, the portal and its payments, with SERVICE_SECRET and the same TICKET_SECRET.
//                     Unset: this node runs them itself
//   NODE_URL=auto, SHARD=auto   v8 (B2): on Fly, for the autoscaler's identical machines (README, scripts/split-services.sh)
//   GET /metrics/prom  the player counts for Prometheus (Fly scrapes it; the autoscaler reads it)
// On SIGTERM such a node drains: no new players, and it exits when its last match ends.
//
// Lagos Life matches (Phase 3) — server-side only, never in the game's code:
//   VATAR_SECRET          vtr_test_… (sandbox) or vtr_live_… (after approval)
//   VATAR_RESULTS_SECRET  signs match results
//   VATAR_WEBHOOK_SECRET  vtr_whsec_… — checks webhook signatures (optional)
//   VATAR_API             default https://lagoslife.app/api/games/v1
// Without VATAR_SECRET + VATAR_RESULTS_SECRET, match requests get "vatar_off".
//
//   ADMIN_TOKEN           long random string; unlocks GET /reports for moderators,
//                         and DELETE /profiles/<key> (a player's rank, on request: Agreement §8.2(e))
//
// Rank profiles (SPEC-V3 §1.4), in DATA_DIR/profiles.db. Lagos Life players are
// checked with Lagos Life (VATAR_SECRET); EMILGO accounts with the app's Supabase:
//   SUPABASE_URL          the EMILGO project's URL (its public signing keys)
//   SUPABASE_JWT_SECRET   or the project's JWT secret, for HS256 projects
// Without either, EMILGO players play unranked (their phone keeps its own count).
//   DATA_DIR              where the ownership database lives (default ./data)
//
// Billboards (SPEC-V3 §8; ads.ts): SUPABASE_URL, SUPABASE_ANON_KEY and GAME_ADS_KEY.
// Without them every board shows EMILGO Games' own (house) boards.
// v8 (A8): the owner's switch (switches.ts; off by default): GET /billboards, POST /billboards { on } with
// ADMIN_TOKEN, or BILLBOARDS=on at start. Off: house boards only, no booking, no Advertise button.
//   GET  /advertise             the advertiser portal (portal.ts): sign in, make an ad, book a board, pay
//   POST /ads/v1/checkout       book + the checkout (billing.ts); GET /ads/v1/verify/<ref>
//   POST /ads/v1/webhook/<paystack|flutterwave>   the provider's confirmation
//   AD_BILLING_KEY (24+ chars), CHECKOUT (paystack | flutterwave), PAYSTACK_SECRET_KEY, or FLUTTERWAVE_SECRET_KEY
//   and FLUTTERWAVE_WEBHOOK_HASH. No key: test mode (no money moves).
//   TICKET_SECRET         32+ chars; signs ownership tickets. Required when running several processes
//
//   SITE_DIR              a web build of the game to serve at / (site.ts). Unset = no pages, as on the docker-compose server

import { randomBytes, randomInt } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";

import { familyOn, liveOffList, NET } from "../../src/config";
import { loadBillboardSwitch, loadSwitches, mirrorBillboards, offForPhones, saveSwitches } from "./switches";
import { commerceProxy, createCommerce, isCommercePath, SERVICE_HEADERS } from "./commerce";
import { cleanName, ERROR_TEXT, parseClient, type ClientMsg, type ErrorCode } from "../../src/net/protocol";
import { now } from "./clock";
import { Lobby } from "./lobby";
import { Peer } from "./peer";
import { loadContent } from "./content";
import { Presence } from "./presence";
import { HttpProfiles, Identity, SqliteProfiles, utcDay, type ProfileStore } from "./profiles";
import { analyticsFromEnv, type Props } from "./analytics";
import { Leaderboard } from "./leaderboard";
import { sharedFromEnv } from "./shared";
import { Room } from "./room";
import { matchXp, runXp } from "../../src/rank/xp";
import { RunBoard, verifyRun } from "./runs";
import { loadSite } from "./site";
import { dailySeed } from "../../src/game/modules/survival";
import { rankOf } from "../../src/rank/ladder";
import { divisionIndex } from "../../src/content/validate";
import { WEAPON_RANK, type RunWeapon } from "../../src/config";
import { BOOST_IDS, BOOST_SLOTS } from "../../src/shop/boosts";
import { allowedLook, type WireLook } from "../../src/shop/catalog";
import { startBeating } from "./directory";
import { worldFor } from "./ffa";
import { reachOf } from "../../src/game/core/reach";
import { BUILTIN_MANIFEST } from "../../src/content/modes";
import { Tickets } from "./shop";
import { VatarApi, vatarConfigFromEnv } from "./vatar";

const PORT = Number(process.env.PORT ?? 8787);
// v4 room directory (directory.ts): set all four to run as one node of many.
// v8 (B2): on Fly, NODE_URL=auto and SHARD=auto let the autoscaler add identical machines: each one's address is
// the app's with its machine id (?m=…, Fly's proxy replays the socket to that machine), and its letter is the first
// one free in the directory.
const FLY_MACHINE = /^[0-9a-f]{6,24}$/.test(process.env.FLY_MACHINE_ID ?? "") ? process.env.FLY_MACHINE_ID! : "";
const DIR = {
  url: process.env.DIRECTORY?.trim() || "",
  secret: process.env.DIR_SECRET?.trim() || "",
  node:
    process.env.NODE_URL?.trim() === "auto"
      ? FLY_MACHINE && process.env.FLY_APP_NAME
        ? `wss://${process.env.FLY_APP_NAME}.fly.dev/?m=${FLY_MACHINE}`
        : ""
      : process.env.NODE_URL?.trim() || "",
  shard: (process.env.SHARD?.trim() || "").toUpperCase(),
  cap: Number(process.env.NODE_CAP ?? 2000),
};
const ON_DIR = !!(DIR.url && DIR.secret && DIR.node && DIR.shard);
const MAX_PEERS = Number(process.env.MAX_PEERS ?? 20000);
const MAX_PER_IP = Number(process.env.MAX_PER_IP ?? 32);
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const ORIGINS = (process.env.GAMES_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const vatarCfg = vatarConfigFromEnv(process.env);
const vatar = vatarCfg ? new VatarApi(vatarCfg) : null;
// Match events, without player ids or names: enough to operate, nothing to leak.
loadSwitches();
loadBillboardSwitch();
const lobby = new Lobby(vatar, (event, info) => {
  console.log(`match ${event} ${JSON.stringify(info)}`);
  analytics.track(`match_${event}`, info as Props);
}, {
  ballHaunt: process.env.BALL_HAUNT === "1",
  xpOf: (peer) => (peer.profile ? (profiles.get(peer.profile)?.xp ?? 0) : 0),
  shard: DIR.shard === "AUTO" ? "" : DIR.shard,
});
// v6 max (3.12): what the nodes share (Redis when REDIS_URL is set, else this process's memory), the weekly
// leaderboard on it, and write-only analytics.
const shared = sharedFromEnv(process.env);
const NODE_NAME = DIR.shard === "AUTO" ? FLY_MACHINE || `n${randomBytes(4).toString("hex")}` : DIR.shard || "solo";
const presence = new Presence(lobby, shared, NODE_NAME);
const leaderboard = new Leaderboard(shared);
const analytics = analyticsFromEnv(process.env, NODE_NAME);
// v8 (B2): commerce (the shop, the billboards, the portal and its payments, commerce.ts). COMMERCE_URL unset: this
// node runs it, as it always did. Set: the commerce service (commerceMain.ts) does, and this node passes those paths
// through; it only checks tickets (the same TICKET_SECRET) and mirrors the owner's billboards switch for the phones.
const COMMERCE_URL = process.env.COMMERCE_URL?.trim() || "";
const commerce = COMMERCE_URL
  ? null
  : createCommerce(process.env, { addressOf, originOf, onBillboards: () => tellPhonesOff() });
const tickets = commerce ? (commerce.shop?.tickets ?? null) : vatar ? new Tickets(process.env.TICKET_SECRET, vatar.mode) : null;
if (COMMERCE_URL && vatar && (process.env.TICKET_SECRET?.length ?? 0) < 32) console.warn("commerce: set TICKET_SECRET (32+ chars, the same as the commerce service's) or bought looks won't show");
const proxy = COMMERCE_URL ? commerceProxy(COMMERCE_URL, process.env.SERVICE_SECRET?.trim() ?? "", { addressOf, originOf }) : null;

function commerceRoute(req: IncomingMessage, res: import("node:http").ServerResponse): void {
  if (commerce) return commerce.handle(req, res);
  // The switch moved through this node: mirror it now and tell the phones (the others catch up within 20 s).
  const onSwitch =
    req.url === "/billboards" && req.method === "POST"
      ? (status: number, body: Buffer) => {
          if (status !== 200) return;
          try {
            const on = JSON.parse(body.toString("utf8"))?.on;
            if (typeof on === "boolean" && mirrorBillboards(on)) tellPhonesOff();
          } catch {
            /* not JSON: nothing moved */
          }
        }
      : undefined;
  proxy!(req, res, onSwitch);
}

/** The phones' "off" list changed (a mode, or the billboards switch): say so to every one connected. */
function tellPhonesOff(): void {
  const off = offForPhones(liveOffList());
  for (const p of peers.values()) if (p.connected) p.send({ t: "modes", off });
}

if (COMMERCE_URL) {
  const pull = (): void => {
    fetch(new URL("/billboards", COMMERCE_URL), { headers: { [SERVICE_HEADERS.auth]: process.env.SERVICE_SECRET?.trim() ?? "" }, signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? (r.json() as Promise<{ on?: unknown }>) : null))
      .then((v: { on?: unknown } | null) => {
        if (typeof v?.on === "boolean" && mirrorBillboards(v.on)) tellPhonesOff();
      })
      .catch(() => {
        /* the service asleep or restarting: keep what we had */
      });
  };
  pull();
  setInterval(pull, 20_000).unref();
}

/** The modes this server referees, and the signed copy it hands phones (content.ts). */
const content = loadContent(process.env);
// v6 max (3.12): PROFILE_URL set: the profile service (profileMain.ts) keeps them; else this node's own SQLite.
const profiles: ProfileStore = process.env.PROFILE_URL?.trim()
  ? new HttpProfiles(process.env.PROFILE_URL.trim(), process.env.SERVICE_SECRET?.trim() ?? "")
  : new SqliteProfiles(`${process.env.DATA_DIR ?? "./data"}/profiles.db`);
const identity = new Identity(vatar, { url: process.env.SUPABASE_URL?.trim() || null, secret: process.env.SUPABASE_JWT_SECRET?.trim() || null });

// Rank XP: the referee's facts in, the profile's total out. A guest still hears
// what the match earned (their phone keeps a count for that device only).
Room.onAward = (peer, facts) => {
  const day = utcDay();
  const had = peer.profile ? profiles.get(peer.profile) : null;
  const gain = matchXp({ ...facts, firstToday: !!peer.profile && had?.lastDay !== day });
  if (peer.profile) {
    const p = profiles.award(peer.profile, gain, facts.won, day);
    leaderboard.add(peer.profile, peer.name, gain);
    peer.streak = p.streak;
    peer.look = withStreak(peer.look, p.streak);
    peer.send({ t: "rank", xp: p.xp, gain, st: p.streak });
  } else {
    peer.send({ t: "rank", gain, off: 1 });
  }
};

/** The streak glow (§10.18): on the look everyone sees, from the profile (3 wins in a row or more), never from the phone. */
function withStreak(look: WireLook, streak: number): WireLook {
  const { st: _, ...rest } = look;
  return streak >= 3 ? { ...rest, st: Math.min(99, streak) } : rest;
}

// Dead Streets runs (Phase 7): asked for, sent in parts, checked (runs.ts), counted.
const runBoard = new RunBoard(`${process.env.DATA_DIR ?? "./data"}/runs.db`);
const runs = new Map<string, { id: string; seed: number; at: number; pts: number[]; daily: string | null }>();

function runEnd(peer: Peer, msg: Extract<ClientMsg, { t: "runend" }>): void {
  const r = runs.get(peer.id);
  if (!r || r.id !== msg.id) return void peer.send({ t: "runres", ok: false, why: "unknown run" });
  runs.delete(peer.id);
  const claim = { secs: msg.secs, fin: msg.fin, kills: msg.kills, heads: msg.heads, route: msg.route };
  // A rank weapon only from the rank that gives it (§2.4).
  const wp = (msg.wp ?? "pistol") as RunWeapon;
  const need = WEAPON_RANK[wp];
  const xpNow = peer.profile ? (profiles.get(peer.profile)?.xp ?? 0) : 0;
  if (!need || rankOf(xpNow).k < divisionIndex(need)) return void peer.send({ t: "runres", ok: false, why: "weapon" });
  const v = verifyRun(r.pts, claim, (Date.now() - r.at) / 1000);
  if (!v.ok) {
    console.log(`run refused: ${v.why}`);
    return void peer.send({ t: "runres", ok: false, why: v.why });
  }
  const day = utcDay();
  const had = peer.profile ? profiles.get(peer.profile) : null;
  const gain = runXp({ finished: msg.fin, seconds: msg.secs, route: msg.fin ? 1 : msg.route, kills: msg.kills, headshots: msg.heads, lore: 0, charm: msg.charm ?? 1, firstToday: !!peer.profile && had?.lastDay !== day });
  let best: number | undefined;
  let place: number | undefined;
  if (peer.profile) {
    const p = profiles.award(peer.profile, gain, msg.fin, day);
    leaderboard.add(peer.profile, peer.name, gain);
    analytics.track("run_end", { finished: msg.fin, daily: !!r.daily });
    peer.send({ t: "rank", xp: p.xp, gain, st: p.streak });
    if (msg.fin && r.daily) place = runBoard.putDaily(peer.profile, r.daily, Math.round(msg.secs * 10) / 10);
    else if (msg.fin) ({ best, place } = runBoard.put(peer.profile, Math.round(msg.secs * 10) / 10, gain, day));
  } else peer.send({ t: "rank", gain, off: 1 });
  const board = r.daily ? runBoard.topDaily(r.daily, peer.profile) : runBoard.top(peer.profile);
  peer.send({ t: "runres", ok: true, gain, ...(best !== undefined ? { best } : {}), ...(place !== undefined ? { place } : {}), board, ...(r.daily ? { daily: true } : {}) });
}

// Commends (§10.12): counted on the commended player's profile (a guest just hears it).
Room.onCommend = (from, to) => {
  const n = to.profile ? profiles.commend(to.profile) : undefined;
  to.send({ t: "honour", by: from.name, ...(n !== undefined ? { n } : {}) });
  from.send({ t: "note", text: `You commended ${to.name}` });
};

const peers = new Map<string, Peer>(); // by id
const byToken = new Map<string, Peer>();
const perIp = new Map<string, number>();
const tickCost: number[] = [];
const started = now();
let messagesIn = 0;

/**
 * Reports, kept in memory for whoever moderates (a person — see the README).
 * Room-scoped: what was said, by which display name, and why. No addresses,
 * no ids that outlive the process.
 */
interface Report {
  at: string;
  reason: string;
  name: string;
  lines: string[];
}
const reports: Report[] = [];

// ── HTTP ──────────────────────────────────────────────────────────────────────

const site = process.env.SITE_DIR ? loadSite(process.env.SITE_DIR) : null;
if (process.env.SITE_DIR && !site) console.warn(`SITE_DIR ${process.env.SITE_DIR} has no index.html: serving no pages`);

const http = createServer((req, res) => {
  // v8 (B2): the shop, the billboards, the portal and its payments: here, or passed through to the commerce service.
  if (isCommercePath(req.url)) {
    commerceRoute(req, res);
    return;
  }
  if (req.url === "/reports") {
    const token = process.env.ADMIN_TOKEN;
    const got = String(req.headers.authorization ?? "");
    if (!token || token.length < 24 || got !== `Bearer ${token}`) return void res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(reports));
    return;
  }
  if (req.url === "/modes") {
    switchRoute(req, res);
    return;
  }
  if (req.url === "/content/v1/manifest" && req.method === "GET") {
    if (!content.signed) return void res.writeHead(404).end();
    res
      .writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" })
      .end(content.signed);
    return;
  }
  if (req.url?.startsWith("/profiles/") && req.method === "DELETE") {
    const token = process.env.ADMIN_TOKEN;
    const got = String(req.headers.authorization ?? "");
    if (!token || token.length < 24 || got !== `Bearer ${token}`) return void res.writeHead(404).end();
    const key = decodeURIComponent(req.url.slice("/profiles/".length));
    const gone = profiles.remove(key);
    runBoard.remove(key);
    res.writeHead(gone ? 204 : 404).end();
    return;
  }
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end("ok");
    return;
  }
  // v8 (B2): the same counts for Fly's Prometheus (fly.toml [metrics]), which the autoscaler reads.
  if (req.url === "/metrics/prom") {
    const st = lobby.stats();
    const sorted = [...tickCost].sort((a, b) => a - b);
    const p99 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] : 0;
    const lines = [
      "# TYPE lootline_players gauge",
      `lootline_players ${peers.size}`,
      "# TYPE lootline_rooms gauge",
      `lootline_rooms ${st.rooms}`,
      "# TYPE lootline_playing gauge",
      `lootline_playing ${st.playing}`,
      "# TYPE lootline_tick_p99_ms gauge",
      `lootline_tick_p99_ms ${round2(p99)}`,
      "# TYPE lootline_draining gauge",
      `lootline_draining ${draining ? 1 : 0}`,
    ];
    res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4", "Cache-Control": "no-store" }).end(lines.join("\n") + "\n");
    return;
  }
  if (req.url === "/metrics") {
    const sorted = [...tickCost].sort((a, b) => a - b);
    const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0);
    const body = {
      uptimeS: Math.round((now() - started) / 1000),
      peers: peers.size,
      connected: [...peers.values()].filter((p) => p.connected).length,
      ...lobby.stats(),
      tickMs: { p50: round2(pct(0.5)), p99: round2(pct(0.99)), max: round2(sorted[sorted.length - 1] ?? 0) },
      messagesIn,
      reports: reports.length,
      ads: commerce ? { on: commerce.billboards.configured, ...commerce.billboards.stats } : { split: COMMERCE_URL },
      rssMb: Math.round(process.memoryUsage().rss / 1e6),
    };
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    return;
  }
  if (site?.(req, res)) return;
  res.writeHead(404).end();
});

// ── WebSocket ─────────────────────────────────────────────────────────────────

const wss = new WebSocketServer({
  server: http,
  maxPayload: NET.maxMessageBytes,
  perMessageDeflate: false, // CPU per message matters more than bytes at 6 KB/s
  verifyClient: ({ req, origin }: { req: IncomingMessage; origin: string }, done: (ok: boolean, code?: number, msg?: string, headers?: Record<string, string>) => void) => {
    if (ORIGINS.length && !ORIGINS.includes(origin)) return done(false, 403);
    if (peers.size >= MAX_PEERS) return done(false, 503);
    if ((perIp.get(addressOf(req)) ?? 0) >= MAX_PER_IP) return done(false, 429);
    // v8 (B2): a socket meant for another machine of this app (its ?m=): Fly's proxy replays it there.
    const m = /[?&]m=([0-9a-f]{6,24})(?:&|$)/.exec(req.url ?? "")?.[1];
    if (FLY_MACHINE && m && m !== FLY_MACHINE) return done(false, 409, "replay", { "fly-replay": `instance=${m}` });
    done(true);
  },
});

wss.on("connection", (socket: WebSocket, req: IncomingMessage) => {
  const ip = addressOf(req);
  perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
  let peer: Peer | null = new Peer(socket, ip);
  // Until hello, this connection is nobody. Five seconds to say who you are.
  const helloTimer = setTimeout(() => {
    if (peer && !peer.hello) socket.close(4000, "no hello");
  }, 5000);

  socket.on("message", (data, isBinary) => {
    if (!peer || isBinary) return;
    messagesIn++;
    peer.lastSeen = now();
    if (!peer.allow()) {
      if (peer.abusive) socket.close(4008, "rate");
      return;
    }
    const msg = parseClient(data.toString());
    if (!msg) return sendErr(peer, "bad");
    if (!peer.hello) {
      if (msg.t !== "hello") return;
      clearTimeout(helloTimer);
      peer = hello(peer, socket, msg);
      return;
    }
    handle(peer, msg);
  });

  socket.on("close", () => {
    clearTimeout(helloTimer);
    perIp.set(ip, Math.max(0, (perIp.get(ip) ?? 1) - 1));
    if (!perIp.get(ip)) perIp.delete(ip);
    if (!peer || peer.socket !== socket) return; // replaced by a resumed socket
    peer.detach();
    presence.forget(peer);
    const room = lobby.roomOf(peer);
    if (room) room.dropped(peer);
    if (!peer.roomId) forget(peer);
  });

  socket.on("error", () => socket.terminate());
});

/** This request's own origin (for the portal's return address): https behind a proxy, else as it came. */
function originOf(req: IncomingMessage): string | null {
  const host = String(req.headers.host ?? "");
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const proto = process.env.TRUST_PROXY === "1" ? String(req.headers["x-forwarded-proto"] ?? "https").split(",")[0].trim() : "http";
  return `${proto === "http" ? "http" : "https"}://${host}`;
}

/**
 * The live kill switch. GET /modes: what's off (anyone). POST /modes { off: [...] }
 * with the admin token: turn those off and everything else back on, say so to
 * every phone. A match already running plays out; no new one starts.
 */
function switchRoute(req: IncomingMessage, res: import("node:http").ServerResponse): void {
  const json = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };
  if (req.method === "GET") return void res.writeHead(200, json).end(JSON.stringify({ off: offForPhones(liveOffList()) }));
  if (req.method !== "POST") return void res.writeHead(405).end();
  const token = process.env.ADMIN_TOKEN;
  if (!token || token.length < 24 || String(req.headers.authorization ?? "") !== `Bearer ${token}`) return void res.writeHead(404).end();
  let raw = "";
  req.on("data", (c) => {
    raw += c;
    if (raw.length > 8192) req.destroy();
  });
  req.on("end", () => {
    let off: string[] | null = null;
    try {
      off = saveSwitches(JSON.parse(raw)?.off);
    } catch {
      off = null;
    }
    if (!off) return void res.writeHead(400, json).end(JSON.stringify({ error: "off must be a list of mode ids or games" }));
    for (const p of peers.values()) if (p.connected) p.send({ t: "modes", off: offForPhones(off) });
    console.log(`modes: off = ${off.join(", ") || "(none)"}`);
    res.writeHead(200, json).end(JSON.stringify({ off }));
  });
}

function hello(fresh: Peer, socket: WebSocket, msg: Extract<ClientMsg, { t: "hello" }>): Peer | null {
  if (msg.v !== NET.protocol) {
    fresh.send({ t: "err", code: "version", msg: ERROR_TEXT.version });
    socket.close(4001, "version");
    return null;
  }

  // Resume: the same player after a dropped connection keeps their seat.
  const old = msg.resume ? byToken.get(msg.resume) : undefined;
  if (old) {
    const previous = old.socket;
    old.attach(socket);
    if (previous && previous !== socket) previous.close(4002, "replaced");
    old.send({ t: "welcome", id: old.id, token: old.token, s: now(), name: old.name, off: offForPhones(liveOffList()), ...counts() });
    pingSoon(old);
    lobby.roomOf(old)?.rejoined(old);
    if (old.fid) presence.identify(old, old.fid, [...old.friendFids]);
    return old;
  }

  fresh.hello = true;
  fresh.name = cleanName(msg.name, () => `Guest ${1000 + Math.floor(Math.random() * 9000)}`);
  peers.set(fresh.id, fresh);
  byToken.set(fresh.token, fresh);
  fresh.send({ t: "welcome", id: fresh.id, token: fresh.token, s: now(), name: fresh.name, off: offForPhones(liveOffList()), ...counts() });
  pingSoon(fresh);
  return fresh;
}

function handle(peer: Peer, msg: ClientMsg): void {
  const room = lobby.roomOf(peer);
  switch (msg.t) {
    case "in":
      room?.input(peer, msg.x, msg.z, msg.b, msg.j, msg.a, msg.g, msg.i, msg.k, msg.y, msg.p, msg.w);
      break;
    case "fq":
      sendErr(peer, lobby.fq(peer, msg.m, msg.r === true));
      break;
    case "party":
      sendErr(peer, lobby.party(peer, msg.op, msg.op === "join" ? msg.code : ""));
      break;
    case "pong":
      peer.pong(msg.s);
      break;
    case "quick":
      sendErr(peer, lobby.quick(peer, msg.mode, msg.dist));
      break;
    case "create":
      sendErr(peer, lobby.create(peer, msg.size, msg.mode, msg.dist, msg.m));
      break;
    case "join":
      sendErr(peer, lobby.join(peer, msg.code));
      break;
    case "ready":
      room?.setReady(peer, msg.on);
      break;
    case "skip":
      room?.skip(peer);
      break;
    case "leave":
      lobby.leave(peer);
      peer.send({ t: "left" });
      break;
    case "chat":
      room?.chat(peer, msg.text);
      break;
    case "emote":
      room?.emote(peer, msg.e);
      break;
    case "commend":
      room?.commend(peer, msg.id);
      break;
    case "mvote":
      room?.airfallVote(peer, msg.c);
      break;
    case "runstart": {
      if (!familyOn("survival")) return void peer.send({ t: "err", code: "mode_off", msg: ERROR_TEXT.mode_off });
      const id = randomBytes(6).toString("hex");
      // The Daily Run: one seed for everyone today, its own board.
      const daily = msg.daily ? utcDay() : null;
      const seed = daily ? dailySeed(daily) : randomInt(1, 2 ** 31 - 1);
      runs.set(peer.id, { id, seed, at: Date.now(), pts: [], daily });
      peer.send({ t: "runtok", id, seed });
      break;
    }
    case "runpart": {
      const r = runs.get(peer.id);
      if (r && r.id === msg.id && r.pts.length + msg.pts.length <= 12000) r.pts.push(...msg.pts);
      break;
    }
    case "runend":
      runEnd(peer, msg);
      break;
    case "sping":
      room?.squadPing(peer, msg.k, msg.x, msg.z);
      break;
    case "report": {
      const target = room?.peerInSeat(msg.id);
      if (!target || target === peer) break;
      reports.push({ at: new Date().toISOString(), reason: msg.reason, name: target.name, lines: [...target.recent] });
      if (reports.length > 500) reports.shift();
      console.log(`report ${msg.reason} (${reports.length} held)`);
      peer.send({ t: "note", text: "Reported. Thank you — we'll look at it." });
      break;
    }
    case "block": {
      const target = room?.peerInSeat(msg.id);
      if (!target || target === peer) break;
      peer.blocks.add(target.id);
      target.blocks.add(peer.id);
      peer.send({ t: "note", text: `Blocked ${target.name}. You won't see each other's messages or be matched together.` });
      break;
    }
    case "look": {
      // Only what a genuine ticket says you own is ever shown to anyone.
      const t = msg.ticket ? tickets?.verify(msg.ticket) : null;
      peer.owned = new Set(t?.o ?? []);
      peer.look = withStreak(allowedLook(msg.look, peer.owned, peer.profile ? (profiles.get(peer.profile)?.xp ?? 0) : 0), peer.streak);
      // The room shows everyone's look while they wait together.
      lobby.roomOf(peer)?.broadcastRoom();
      break;
    }
    case "prefs":
      // Boosts count only in free rooms (room.ts leaves them out of staked matches).
      peer.boosts = [...new Set(msg.bo.map((i) => BOOST_IDS[i]).filter(Boolean))].slice(0, BOOST_SLOTS);
      peer.saver = msg.ds;
      peer.acceptsReqs = msg.fr;
      break;
    case "me":
      presence.identify(peer, msg.fid, msg.friends);
      break;
    case "freq": {
      const note = presence.request(peer, room?.peerInSeat(msg.id) ?? peers.get(msg.id));
      peer.send({ t: "note", text: note ?? "Friend request sent." });
      break;
    }
    case "facc":
      presence.accept(peer, peers.get(msg.id));
      break;
    case "inv":
      peer.send({ t: "note", text: presence.invite(peer, msg.fid) });
      break;
    // ── v6 max (3.11): direct messages and the public card ──
    case "dm":
      presence.dm(peer, msg.to, msg.text, msg.n);
      analytics.track("dm");
      break;
    case "dmrep":
      void presence.evidence(peer.fid, msg.fid).then((lines) => {
        reports.push({ at: new Date().toISOString(), reason: msg.reason, name: `(direct messages)${lines.length ? "" : " no lines held"}`, lines });
        if (reports.length > 500) reports.shift();
        console.log(`report ${msg.reason} on direct messages (${reports.length} held)`);
        analytics.track("report", { reason: msg.reason, dm: true });
        peer.send({ t: "note", text: "Reported. Thank you — we'll look at it." });
      });
      break;
    case "lbq": {
      // A profile's own board; a guest sees the board of the copy they're in.
      const kind = peer.profile ? Leaderboard.kindOf(peer.profile) : msg.k;
      void leaderboard
        .top(kind, 20, peer.profile)
        .then((b) => peer.send({ t: "lb", ...b }))
        .catch(() => peer.send({ t: "lb", week: "", rows: [], me: null }));
      break;
    }
    case "card": {
      // The rank from the server's own profile when there is one; the rest is the phone's (cosmetic).
      const xp = peer.profile ? profiles.get(peer.profile)?.xp : undefined;
      peer.card = { ...msg.c, ...(xp !== undefined ? { r: rankOf(xp).k } : {}) };
      peer.acceptsDms = msg.dms;
      break;
    }
    case "cardq": {
      const target = msg.fid ? presence.friend(peer, msg.fid) : msg.id ? (room?.peerInSeat(msg.id) ?? peers.get(msg.id) ?? null) : null;
      const where = msg.fid ? { fid: msg.fid } : { id: msg.id };
      if (!target || target.blockedWith(peer)) return void peer.send({ t: "card", ...where, name: "", c: null });
      const c = target.card;
      // A private card: the name, rank and badge only.
      peer.send({ t: "card", ...where, name: target.name, c: c ? (c.p ? { r: c.r, ...(c.aw ? { aw: c.aw } : {}), m: 0, w: 0, k: 0, hs: 0, b: 0, h: 0, p: 1 } : c) : null });
      break;
    }
    case "vmatch":
      lobby
        .playMatch(peer, msg.id, msg.session)
        .then((code) => sendErr(peer, code))
        .catch(() => sendErr(peer, "verify"));
      break;
    case "id":
      // Who am I, for my rank: checked with Lagos Life or against the EMILGO project's keys.
      identity
        .verify(msg.k, msg.tok)
        .then(async (key) => {
          // The profile service's copy first (a node of many); a local store has it already.
          await profiles.warm?.(key);
          peer.profile = key;
          const p = profiles.get(key);
          peer.streak = p?.streak ?? 0;
          peer.look = withStreak(peer.look, peer.streak);
          peer.send({ t: "rank", xp: p?.xp ?? 0, ...(p?.honour ? { hon: p.honour } : {}), st: peer.streak });
        })
        .catch(() => {
          peer.profile = null;
          peer.send({ t: "rank", off: 1 });
        });
      break;
    case "hello":
      break;
  }
}

function sendErr(peer: Peer, code: ErrorCode | null): void {
  if (code) peer.send({ t: "err", code, msg: ERROR_TEXT[code] });
}

/** Three quick pings so the first round already has a lag allowance. */
function pingSoon(peer: Peer): void {
  for (const ms of [50, 400, 800]) setTimeout(() => peer.connected && peer.ping(), ms);
}

function forget(peer: Peer): void {
  peers.delete(peer.id);
  byToken.delete(peer.token);
}

function addressOf(req: IncomingMessage): string {
  if (TRUST_PROXY) {
    // Behind a Cloudflare tunnel every connection comes from cloudflared;
    // Cloudflare sets CF-Connecting-IP to the real player and overwrites any
    // copy the player sends.
    const cf = String(req.headers["cf-connecting-ip"] ?? "").trim();
    if (cf) return cf;
    const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress ?? "?";
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// ── Loops ─────────────────────────────────────────────────────────────────────

const STEP = 1 / NET.tickHz;
let last = now();
let acc = 0;
let slowSaid = 0;

// Runs at ~2× the tick rate so steps land close to on time; the accumulator
// keeps the referee on an exact 60 Hz however the timer jitters.
setInterval(() => {
  const t = now();
  acc += (t - last) / 1000;
  last = t;
  let steps = 0;
  const t0 = performance.now();
  while (acc >= STEP && steps < 5) {
    lobby.tick(STEP);
    acc -= STEP;
    steps++;
  }
  if (steps === 5) acc = 0; // never spiral after a stall
  if (steps) {
    const ms = performance.now() - t0;
    if (ms > 50 && lobby.slowest.ms > 20 && t - slowSaid > 10_000) {
      slowSaid = t;
      console.log(`slow step ${Math.round(ms)} ms: worst room ${Math.round(lobby.slowest.ms)} ms (${lobby.slowest.what})`);
    }
    lobby.slowest = { ms: 0, what: "" };
    tickCost.push(ms / steps);
    if (tickCost.length > 600) tickCost.shift();
  }
}, 1000 / NET.tickHz / 2);

/** People on the server, and people in a round right now (the lobby's friends panel). */
function counts(): { on: number; pl: number } {
  let on = 0;
  for (const p of peers.values()) if (p.connected) on++;
  let pl = 0;
  for (const p of peers.values()) if (p.connected && lobby.roomOf(p)?.playing) pl++;
  return { on, pl };
}

// Every 15 s, tell those not mid-round how busy it is.
setInterval(() => {
  const c = counts();
  const msg = Buffer.from(JSON.stringify({ t: "stats", ...c }));
  for (const p of peers.values()) if (p.connected && !lobby.roomOf(p)?.playing) p.sendRaw(msg);
  presence.tellAll();
}, 15_000).unref();

setInterval(() => {
  const t = now();
  for (const peer of peers.values()) {
    if (peer.connected) {
      // A socket that has said nothing for 30 s is dead, whatever TCP thinks.
      if (t - peer.lastSeen > 30_000) peer.socket!.terminate();
      else peer.ping();
    } else if (peer.droppedAt && t - peer.droppedAt > NET.rejoinMs) {
      // Too late to rejoin: give up their seat (and their party) for good.
      lobby.leave(peer);
      lobby.leaveParty(peer);
      forget(peer);
    }
  }
}, NET.pingEveryMs);

// v4: the worlds are built before the first player (Naija Max takes seconds: mid-match it would stall every room).
if (process.env.WARM_WORLDS !== "0") {
  const w0 = performance.now();
  // Each Free For All world and its walk grid (half a second on Naija Max: a match's first use would stall every room).
  for (const map of new Set(BUILTIN_MANIFEST.modes.filter((m) => m.family === "ffa" && m.map !== "any").map((m) => m.map))) {
    const w = worldFor(map);
    reachOf(w.space, w.spawns[0] ?? [0, 0]);
  }
  console.log(`worlds ready in ${Math.round(performance.now() - w0)} ms`);
}

http.listen(PORT, () => {
  console.log(`emilgo games server on :${PORT}${ORIGINS.length ? ` (origins: ${ORIGINS.join(", ")})` : ""}`);
  console.log(vatar ? `Lagos Life matches + shop: ON (${vatar.mode} mode, ${vatarCfg!.api})` : "Lagos Life matches + shop: off (no VATAR_SECRET / VATAR_RESULTS_SECRET)");
  if (vatar) void vatar.keyCheck().then((r) => console.log(r.detail));
  commerce?.start();
  if (COMMERCE_URL) console.log(`commerce: the service at ${COMMERCE_URL} (shop, billboards, portal)`);
});

// v4: one node of many: beat to the directory; on SIGTERM drain first.
let draining = false;
let stopBeating: (() => void) | null = null;
const beatNow = () => {
  const sorted = [...tickCost].sort((a, b) => a - b);
  const st = lobby.stats();
  return {
    shard: DIR.shard,
    url: DIR.node,
    peers: peers.size,
    cap: DIR.cap,
    rooms: st.rooms,
    playing: st.playing,
    tickP99: round2(sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] : 0),
    rssMb: Math.round(process.memoryUsage().rss / 1e6),
    draining,
  };
};

/** v8 (B2): SHARD=auto: take the first letter no live node holds (a race lost: the directory says taken, try the next). */
async function claimShard(): Promise<boolean> {
  const base = DIR.url.replace(/\/$/, "");
  for (let tries = 0; tries < 8; tries++) {
    let used = new Set<string>();
    try {
      const r = await fetch(`${base}/dir/nodes`, { signal: AbortSignal.timeout(5000) });
      const v = (await r.json()) as { nodes?: { shard: string; url: string }[] };
      used = new Set((v.nodes ?? []).filter((n) => n.url !== DIR.node).map((n) => n.shard));
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    const free = [...NET.codeAlphabet].filter((c) => !used.has(c));
    const letter = free[(tries + (FLY_MACHINE ? parseInt(FLY_MACHINE.slice(-4), 16) : 0)) % Math.max(1, free.length)];
    if (!letter) return false;
    DIR.shard = letter;
    const ok = await fetch(`${base}/dir/beat`, { method: "POST", headers: { Authorization: `Bearer ${DIR.secret}`, "Content-Type": "application/json" }, body: JSON.stringify(beatNow()), signal: AbortSignal.timeout(5000) }).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) {
      lobby.setShard(letter);
      return true;
    }
  }
  return false;
}

if (ON_DIR && DIR.shard === "AUTO") {
  DIR.shard = "";
  void claimShard().then((ok) => {
    if (!ok) return console.error(`directory ${DIR.url}: no free shard letter: this node takes no players from it`);
    stopBeating = startBeating(DIR.url, DIR.secret, beatNow);
    console.log(`node ${DIR.shard} (auto) of the directory ${DIR.url} (cap ${DIR.cap})`);
  });
} else if (ON_DIR) {
  stopBeating = startBeating(DIR.url, DIR.secret, beatNow);
  console.log(`node ${DIR.shard} of the directory ${DIR.url} (cap ${DIR.cap})`);
}

function drainThenShutdown(): void {
  if (!stopBeating || draining) return shutdown();
  draining = true;
  console.log("emilgo games server: draining (no new players; leaving after the last match)");
  const started = now();
  const iv = setInterval(() => {
    // Those not mid-match go now (1012: their phone asks the directory for another node).
    for (const p of peers.values()) if (p.connected && !lobby.roomOf(p)?.playing) p.socket?.close(1012, "moved");
    if (lobby.stats().playing === 0 || now() - started > 15 * 60_000) {
      clearInterval(iv);
      stopBeating?.();
      shutdown();
    }
  }, 2000);
}

function shutdown(): void {
  commerce?.close();
  console.log("emilgo games server: shutting down");
  for (const peer of peers.values()) peer.socket?.close(1012, "restart");
  http.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", drainThenShutdown);
process.on("SIGINT", shutdown);
