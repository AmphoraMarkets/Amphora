import { NextResponse, type NextRequest } from "next/server";
import { KEY_MULTIPLIER, countUse, isRevoked, keyId, keyFrom } from "@/lib/apiKeys";

/**
 * Per-IP rate limits for the API (fixed one-minute windows, kept in memory per instance). It stops a single client
 * from hammering the free public endpoints; Vercel's platform DDoS protection still sits in front of this.
 */
export const config = { matcher: "/api/:path*", runtime: "nodejs" };

const WINDOW_MS = 60_000;
const LIMITS: [RegExp, number][] = [
  [/^\/api\/admin/, 20],              // guesses at ADMIN_SECRET
  [/^\/api\/simulate/, 40],          // each call is a full EVM simulation upstream
  [/^\/api\/(swap|pendle\/quote)/, 60],
  [/^\/api\/(net|lenders|v1\/wallets)/, 60],
  [/^\/api\/card/, 30],              // image rendering
  [/^\/api\/client-error/, 20],      // browser error reports
  [/^\/api\/csp-report/, 30],        // CSP violation reports
  [/^\/api\/report/, 12],            // pages a wallet's whole year from Hyperliquid
  [/^\/api\/webhooks/, 10],          // creates and tests outbound deliveries
  [/^\/api\/keys/, 10],              // creates API keys
  [/^\/api\/treasury/, 30],          // reads every wallet of a treasury
  [/^\/api\/sandbox/, 20],           // replays every position of a lender
  [/^\/api\/mcp/, 60],               // AI agents
  [/^\/api\/(v1\/)?stream/, 20],      // each one opens a long-lived WebSocket
  [/^\/api\//, 240]
];
const hits = new Map<string, { n: number; reset: number }>();

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Scheduled jobs authenticate with CRON_SECRET and must never be throttled.
  if ((path.startsWith("/api/alerts/") || path === "/api/route-canary") && req.headers.get("authorization")) return NextResponse.next();
  if (req.method === "OPTIONS") return NextResponse.next();
  // Logos are a dozen small cached images per page; the CDN serves them, so they never count against the limit.
  if (path.startsWith("/api/logo/")) return NextResponse.next();
  // The token address is cached at the edge and must always reach the page.
  if (path === "/api/token-ca") return NextResponse.next();
  // The live stream re-reads Amphora's own endpoints from the server; those reads were already limited at connect.
  const internal = process.env.CRON_SECRET && req.headers.get("x-amphora-internal") === process.env.CRON_SECRET;
  if (internal) return NextResponse.next();
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const [re, base] = LIMITS.find(([r]) => r.test(path))!;
  // A genuine, unrevoked API key gets its own bucket at 5x the anonymous limit (key creation itself is not raised).
  let kid = keyId(keyFrom(req.headers) ?? req.nextUrl.searchParams.get("key")); // browsers cannot set WebSocket headers
  if (kid && (await isRevoked(kid))) kid = null;
  const limit = kid && !path.startsWith("/api/keys") ? base * KEY_MULTIPLIER : base;
  const key = kid ? `${re.source}|k:${kid}` : `${re.source}|${ip}`;
  if (kid) countUse(kid, path);
  const now = Date.now();
  let h = hits.get(key);
  if (!h || h.reset <= now) { h = { n: 0, reset: now + WINDOW_MS }; hits.set(key, h); }
  h.n++;
  if (hits.size > 50_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  const left = Math.max(0, limit - h.n);
  if (h.n > limit) {
    return new NextResponse(JSON.stringify({ error: "Too many requests. Slow down a little and try again shortly." }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(Math.ceil((h.reset - now) / 1000)), "x-ratelimit-limit": String(limit), "x-ratelimit-remaining": "0", "access-control-allow-origin": "*" }
    });
  }
  const res = NextResponse.next();
  res.headers.set("x-ratelimit-limit", String(limit));
  res.headers.set("x-ratelimit-remaining", String(left));
  if (kid) res.headers.set("x-api-key-id", kid);
  return res;
}
