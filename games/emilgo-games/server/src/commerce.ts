// v8 (B2): the commerce side of the server: the shop (Lagos Life purchases), the billboards (the per-match feed and
// the seconds seen), and the advertiser portal with its payments. One set of routes, run two ways:
//
//   inside a game node   (no COMMERCE_URL): the node answers these paths itself, as before;
//   on its own           (commerceMain.ts → commerce.mjs): every node sets COMMERCE_URL and passes these paths
//                        through to it (commerceProxy below). Phones never learn the service's address.
//
// The paths:
//   GET  /advertise                      the advertiser portal (portal.ts)
//   POST /ads/v1/checkout                book + pay (billing.ts);  GET /ads/v1/verify/<ref>
//   POST /ads/v1/webhook/<provider>      Paystack / Flutterwave confirmations
//   GET  /ads/v1/match   POST /ads/v1/seen   the billboards (ads.ts)
//   GET|POST /billboards                 the owner's switch (switches.ts)
//   POST /shop/claim   POST /shop/owned  the shop (shop.ts)
//   POST /vatar-webhook                  Lagos Life's nudges (purchase.paid)

import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";

import { adsBackendFromEnv, Billboards } from "./ads";
import { Billing } from "./billing";
import { checkoutFromEnv } from "./checkout";
import { portalHtml } from "./portal";
import { Shop } from "./shop";
import { SqliteStore } from "./store";
import { billboardsOn, setBillboards } from "./switches";
import { VatarApi, vatarConfigFromEnv, webhookSigned } from "./vatar";

/** The paths commerce answers. */
export function isCommercePath(url: string | undefined): boolean {
  if (!url) return false;
  return (
    url === "/advertise" ||
    url.startsWith("/advertise?") ||
    url.startsWith("/ads/v1/") ||
    url === "/billboards" ||
    url === "/shop/claim" ||
    url === "/shop/owned" ||
    url === "/vatar-webhook"
  );
}

export interface CommerceOptions {
  /** The caller's address (rate limits). */
  addressOf(req: IncomingMessage): string;
  /** This request's own https origin (the portal's return address). */
  originOf(req: IncomingMessage): string | null;
  /** The owner's switch moved: tell the phones (a node), or nothing (the service). */
  onBillboards?(on: boolean): void;
  log?(line: string): void;
}

export interface Commerce {
  handle(req: IncomingMessage, res: ServerResponse): void;
  readonly shop: Shop | null;
  readonly billboards: Billboards;
  readonly billing: Billing;
  /** Start the timers (the billboards' minute flush, the shop's retries). */
  start(): void;
  close(): void;
}

export function createCommerce(env: NodeJS.ProcessEnv, opts: CommerceOptions): Commerce {
  const log = opts.log ?? console.log;
  const vatarCfg = vatarConfigFromEnv(env);
  const vatar = vatarCfg ? new VatarApi(vatarCfg) : null;
  const store = vatar ? new SqliteStore(`${env.DATA_DIR ?? "./data"}/emilgo-games.db`) : null;
  const shop = vatar && store ? new Shop(vatar, store, env.TICKET_SECRET, (e, info) => log(`shop ${e} ${JSON.stringify(info)}`)) : null;
  const billboards = new Billboards(adsBackendFromEnv(env));
  billboards.paused = () => !billboardsOn();
  const billing = new Billing(env, checkoutFromEnv(env));
  if (!billing.checkout.live) log(`billboards: no ${billing.checkout.id} key: checkouts run in test mode (no money moves)`);

  const adCalls = new Map<string, number[]>();
  const shopCalls = new Map<string, number[]>();
  /** Webhook delivery ids already handled (each delivery has its own id; retries repeat it). */
  const deliveries = new Set<string>();
  const timers: NodeJS.Timeout[] = [];

  /** At most `per` calls a minute from one address. */
  function limited(calls: Map<string, number[]>, ip: string, per: number): boolean {
    const t = Date.now();
    const list = (calls.get(ip) ?? []).filter((x) => t - x < 60_000);
    if (list.length >= per) return true;
    list.push(t);
    calls.set(ip, list);
    if (calls.size > 50_000) calls.clear();
    return false;
  }

  function readBody(req: IncomingMessage, max: number, done: (raw: Buffer) => void): void {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) req.destroy();
      else chunks.push(c);
    });
    req.on("end", () => done(Buffer.concat(chunks)));
  }

  /** The ads routes: open CORS (no cookies; nothing in them says who you are). */
  function adsRoute(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET, POST" };
    const reply = (status: number, body?: unknown): void => {
      if (status === 204 || body === undefined) return void res.writeHead(status, { ...cors, "Cache-Control": "no-store" }).end();
      res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    };
    if (req.method === "OPTIONS") return reply(204);
    if (limited(adCalls, opts.addressOf(req), 40)) return reply(429, { error: "rate_limited" });
    if (url.pathname === "/ads/v1/match" && req.method === "GET") {
      billboards
        .feed(url.searchParams.get("map") ?? "", url.searchParams.get("host") ?? "")
        .then((r) => reply(r.status, r.body))
        .catch(() => reply(500, { error: "error" }));
      return;
    }
    if (url.pathname === "/ads/v1/seen" && req.method === "POST") {
      readBody(req, 8192, (raw) => {
        let body: unknown = null;
        try {
          body = JSON.parse(raw.toString("utf8"));
        } catch {
          return reply(400, { error: "bad_request" });
        }
        const r = billboards.seen(body);
        reply(r.status, r.status === 204 ? undefined : r.body);
      });
      return;
    }
    reply(404, { error: "not_found" });
  }

  /**
   * v8 (A8): the portal's booking and payment check, and the providers' webhooks (billing.ts). All refused while the
   * owner's switch is off (a webhook still settles a payment already made: the money moved).
   */
  function billingRoute(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const reply = (r: { status: number; body: unknown }): void => void res.writeHead(r.status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(r.body));
    const auth = String(req.headers.authorization ?? "");
    const jwt = auth.startsWith("Bearer ") && auth.length < 4000 ? auth.slice(7) : null;
    const hook = url.pathname.startsWith("/ads/v1/webhook/");
    if (!hook && !billboardsOn()) return reply({ status: 503, body: { error: "Billboards aren't open yet." } });
    if (url.pathname.startsWith("/ads/v1/verify/") && req.method === "GET") {
      void billing.verify(jwt, decodeURIComponent(url.pathname.slice("/ads/v1/verify/".length))).then(reply, () => reply({ status: 500, body: { error: "Please try again." } }));
      return;
    }
    if (req.method !== "POST") return reply({ status: 405, body: {} });
    readBody(req, 65536, (buf) => {
      const raw = buf.toString("utf8");
      if (hook) {
        void billing.webhook(url.pathname.slice("/ads/v1/webhook/".length), req.headers, raw).then(reply, () => reply({ status: 500, body: {} }));
        return;
      }
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(raw) ?? {};
      } catch {
        return reply({ status: 400, body: { error: "bad_request" } });
      }
      void billing.book(jwt, body, opts.originOf(req)).then(reply, () => reply({ status: 500, body: { error: "Please try again." } }));
    });
  }

  /**
   * v8 (A8): the owner's billboards switch. GET /billboards: { on } (anyone). POST /billboards { on: true|false } with
   * the admin token: turn the whole feature on or off now (a node also tells every phone: the lobby's Advertise button).
   */
  function billboardSwitchRoute(req: IncomingMessage, res: ServerResponse): void {
    const json = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };
    if (req.method === "GET") return void res.writeHead(200, json).end(JSON.stringify({ on: billboardsOn() }));
    if (req.method !== "POST") return void res.writeHead(405).end();
    const token = env.ADMIN_TOKEN;
    if (!token || token.length < 24 || String(req.headers.authorization ?? "") !== `Bearer ${token}`) return void res.writeHead(404).end();
    readBody(req, 1024, (raw) => {
      let on: unknown = null;
      try {
        on = JSON.parse(raw.toString("utf8"))?.on;
      } catch {
        on = null;
      }
      if (typeof on !== "boolean") return void res.writeHead(400, json).end(JSON.stringify({ error: "send { \"on\": true } or { \"on\": false }" }));
      setBillboards(on);
      opts.onBillboards?.(on);
      log(`billboards: ${on ? "on" : "off"}`);
      res.writeHead(200, json).end(JSON.stringify({ on }));
    });
  }

  /**
   * Lagos Life webhooks: match.started, match.settled, purchase.paid. They are nudges, never proof: nothing here
   * grants or decides anything. We answer 2xx fast (they allow 5 s), verify the signature in constant time, and drop
   * repeats by delivery id.
   */
  function vatarWebhook(req: IncomingMessage, res: ServerResponse): void {
    readBody(req, 64 * 1024, (raw) => {
      if (!vatarCfg?.webhookSecret) return void res.writeHead(503).end();
      if (!webhookSigned(raw, req.headers["x-vatar-signature"], vatarCfg.webhookSecret)) return void res.writeHead(401).end();
      const delivery = String(req.headers["x-vatar-delivery"] ?? "");
      if (delivery && deliveries.has(delivery)) return void res.writeHead(200).end();
      if (delivery) {
        deliveries.add(delivery);
        if (deliveries.size > 5000) deliveries.delete(deliveries.values().next().value!);
      }
      let evt: { type?: string; mode?: string; data?: { matchId?: string; id?: string; purchaseId?: string } } = {};
      try {
        evt = JSON.parse(raw.toString("utf8"));
      } catch {
        return void res.writeHead(400).end();
      }
      log(`webhook ${String(evt.type)} (${String(evt.mode)})`);
      res.writeHead(200).end();
      // A nudge only: the shop re-checks the purchase with the API before giving anything.
      if (evt.type === "purchase.paid" && typeof evt.data?.purchaseId === "string" && shop) void shop.onPaidWebhook(evt.data.purchaseId);
    });
  }

  /**
   * The shop's HTTP side. CORS is open: these calls carry no cookies and prove who you are only with a Lagos Life
   * session token in the body, which our server checks with Lagos Life itself.
   */
  function shopRoute(req: IncomingMessage, res: ServerResponse, path: string): void {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST" };
    if (req.method === "OPTIONS") return void res.writeHead(204, cors).end();
    if (req.method !== "POST") return void res.writeHead(405, cors).end();
    const reply = (status: number, body: unknown): void => {
      res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    };
    if (!shop) return reply(503, { error: "shop_off" });
    // 30 a minute is plenty for a person, tight for a script.
    if (limited(shopCalls, opts.addressOf(req), 30)) return reply(429, { error: "rate_limited" });
    readBody(req, 4096, (raw) => {
      let body: { session?: unknown; purchaseId?: unknown } = {};
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        return reply(400, { error: "bad_request" });
      }
      const session = typeof body.session === "string" && body.session.length <= 900 ? body.session : null;
      if (!session) return reply(400, { error: "bad_request" });
      const work =
        path === "/shop/claim"
          ? typeof body.purchaseId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(body.purchaseId)
            ? shop.claim(session, body.purchaseId)
            : Promise.resolve({ ok: false as const, status: 400, error: "bad_request" })
          : shop.owned(session);
      work
        .then((r) => (r.ok ? reply(200, { owned: r.owned, ticket: r.ticket, granted: r.granted }) : reply(r.status, { error: r.error })))
        .catch(() => reply(500, { error: "error" }));
    });
  }

  return {
    shop,
    billboards,
    billing,
    handle(req, res) {
      const u = req.url ?? "/";
      if (u === "/advertise" || u.startsWith("/advertise?")) {
        if (req.method !== "GET") return void res.writeHead(405).end();
        const page = portalHtml({ on: billboardsOn(), sb: billing.publicConfig(), provider: billing.checkout.id, live: billing.checkout.live });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "same-origin" }).end(page);
        return;
      }
      if (u.startsWith("/ads/v1/checkout") || u.startsWith("/ads/v1/verify/") || u.startsWith("/ads/v1/webhook/")) return billingRoute(req, res, new URL(u, "http://local"));
      if (u === "/billboards") return billboardSwitchRoute(req, res);
      if (u.startsWith("/ads/v1/")) return adsRoute(req, res, new URL(u, "http://local"));
      if (u === "/shop/claim" || u === "/shop/owned") return shopRoute(req, res, u);
      if (u === "/vatar-webhook" && req.method === "POST") return vatarWebhook(req, res);
      res.writeHead(404).end();
    },
    start() {
      timers.push(setInterval(() => void billboards.flush(), 60_000));
      // Finish any delivery a crash interrupted, now and every five minutes.
      if (shop) {
        void shop.retryUndelivered();
        timers.push(setInterval(() => void shop.retryUndelivered(), 5 * 60_000));
      }
      for (const t of timers) t.unref();
    },
    close() {
      for (const t of timers) clearInterval(t);
      void billboards.flush();
      store?.close();
    },
  };
}

// ── A node in front of the commerce service ──────────────────────────────────

/** The headers a node adds so the service knows the player's address (trusted only with the shared secret). */
export const SERVICE_HEADERS = { ip: "x-lootline-client-ip", origin: "x-lootline-origin", auth: "x-lootline-service" } as const;

/**
 * Passes a commerce request through to COMMERCE_URL, as it came (method, path, body, the headers that matter), plus
 * the player's address and this node's origin. Bodies stream both ways. The service down: 503, the phone retries.
 */
export function commerceProxy(base: string, secret: string, opts: Pick<CommerceOptions, "addressOf" | "originOf">) {
  const target = new URL(base);
  const send = target.protocol === "https:" ? httpsRequest : httpRequest;
  const keep = ["content-type", "content-length", "authorization", "x-vatar-signature", "x-vatar-delivery", "x-paystack-signature", "verif-hash", "accept"];
  return (req: IncomingMessage, res: ServerResponse, done?: (status: number, body: Buffer) => void): void => {
    const headers: Record<string, string> = {};
    for (const h of keep) {
      const v = req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    headers[SERVICE_HEADERS.ip] = opts.addressOf(req);
    const origin = opts.originOf(req);
    if (origin) headers[SERVICE_HEADERS.origin] = origin;
    headers[SERVICE_HEADERS.auth] = secret;
    const out = send(
      { protocol: target.protocol, hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers, timeout: 15_000 },
      (up) => {
        const back: Record<string, string> = {};
        for (const [k, v] of Object.entries(up.headers)) if (typeof v === "string" && k !== "connection" && k !== "transfer-encoding") back[k] = v;
        res.writeHead(up.statusCode ?? 502, back);
        if (!done) return void up.pipe(res);
        const chunks: Buffer[] = [];
        up.on("data", (c: Buffer) => {
          chunks.push(c);
          res.write(c);
        });
        up.on("end", () => {
          res.end();
          done(up.statusCode ?? 502, Buffer.concat(chunks));
        });
      },
    );
    out.on("timeout", () => out.destroy(new Error("timeout")));
    out.on("error", () => {
      if (!res.headersSent) res.writeHead(503, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Retry-After": "2" }).end(JSON.stringify({ error: "busy" }));
      else res.destroy();
    });
    req.pipe(out);
  };
}
