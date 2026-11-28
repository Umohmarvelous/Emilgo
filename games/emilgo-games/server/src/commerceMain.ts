// v8 (B2): the commerce service on its own (commerce.ts): the shop, the billboards, the advertiser portal and its
// payments. Only the game nodes call it (COMMERCE_URL on each, with the same SERVICE_SECRET); a node passes the
// phone's request through as it came, with the player's address added.
//
//   PORT             default 8820
//   SERVICE_SECRET   the nodes' shared secret (16+ chars, required): a call without it is refused
//   DATA_DIR         purchases (emilgo-games.db) and the billboards switch (default ./data)
//   TICKET_SECRET    32+ chars: the SAME value as every node's (they check the tickets this signs)
//   and the shop's and billboards' keys, as on a single node (index.ts): VATAR_*, SUPABASE_*, GAME_ADS_KEY,
//   AD_BILLING_KEY, CHECKOUT, PAYSTACK_SECRET_KEY / FLUTTERWAVE_*, ADMIN_TOKEN
//
// Idle, it may be stopped (Fly's auto stop): its first call after a sleep starts it again (a second or two), and
// nothing is lost: what it keeps is on its volume.

import { createServer, type IncomingMessage } from "node:http";
import { timingSafeEqual } from "node:crypto";

import { createCommerce, isCommercePath, SERVICE_HEADERS } from "./commerce";
import { loadBillboardSwitch } from "./switches";

const PORT = Number(process.env.PORT ?? 8820);
const SECRET = process.env.SERVICE_SECRET?.trim();
if (!SECRET || SECRET.length < 16) {
  console.error("SERVICE_SECRET (16 characters or more) is required");
  process.exit(1);
}
const secret = Buffer.from(SECRET);

function fromNode(req: IncomingMessage): boolean {
  const got = Buffer.from(String(req.headers[SERVICE_HEADERS.auth] ?? ""));
  return got.length === secret.length && timingSafeEqual(got, secret);
}

loadBillboardSwitch();
const commerce = createCommerce(process.env, {
  addressOf: (req) => String(req.headers[SERVICE_HEADERS.ip] ?? "").slice(0, 64) || "?",
  originOf: (req) => {
    const o = String(req.headers[SERVICE_HEADERS.origin] ?? "");
    return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o) ? o : null;
  },
});

const http = createServer((req, res) => {
  if (req.url === "/health") return void res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end("ok");
  if (!fromNode(req)) return void res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "unauthorised" }));
  if (!isCommercePath(req.url)) return void res.writeHead(404).end();
  commerce.handle(req, res);
});

http.listen(PORT, () => {
  console.log(`commerce service on :${PORT} (shop: ${commerce.shop ? "on" : "off"}, billboards backend: ${commerce.billboards.configured ? "on" : "off"})`);
  commerce.start();
});

function shutdown(): void {
  commerce.close();
  http.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
