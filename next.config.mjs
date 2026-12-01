/** @type {import('next').NextConfig} */
// Enforced everywhere: no plugins, no <base> hijack, forms only post to Amphora (HSTS below keeps it on https).
const BASE = "object-src 'none'; base-uri 'self'; form-action 'self'";
const csp = (frame) => `${BASE}; ${frame}`;
const SAFE_FRAME = csp("frame-ancestors 'self' https://app.safe.global https://*.safe.global https://safe.onchainden.com");
// Full policy, report-only for now: violations go to /api/csp-report (shown on /stats) so it can be enforced once the
// wallet SDKs are confirmed clean. Script nonces are not used because they would make every page dynamic.
const REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https://verify.walletconnect.com https://verify.walletconnect.org https://*.reown.com https://*.walletconnect.com https://*.walletconnect.org",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "report-uri /api/csp-report"
].join("; ");
const nextConfig = {
  // Pages that read the chain at build can be slow on a busy RPC (and on CI forks); give them time instead of failing.
  staticPageGenerationTimeout: 180,
  reactStrictMode: true,
  poweredByHeader: false,
  // Once amphora.markets is live, set CANONICAL_HOST=amphora.markets so the old vercel.app address
  // (and www) forward to it with a permanent redirect. Off by default so nothing breaks before the domain exists.
  async redirects() {
    const host = process.env.CANONICAL_HOST;
    if (!host) return [];
    return ["amphora-seven.vercel.app", `www.${host}`].map((from) => ({
      // Pages only: API callers and scheduled jobs on the old address keep working without following a redirect.
      source: "/:path((?!api/).*)",
      has: [{ type: "host", value: from }],
      destination: `https://${host}/:path`,
      permanent: true
    }));
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          // Wallet popups (Coinbase, Safe) must keep a handle to the opener.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "Content-Security-Policy-Report-Only", value: REPORT_ONLY }
        ]
      },
      // Everything except the embeddable widget refuses to be framed.
      { source: "/((?!embed/|app$|app/).*)", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "Content-Security-Policy", value: csp("frame-ancestors 'self'") }] },
      // The app can run as a Safe App: only Safe{Wallet} UIs may frame it.
      { source: "/app", headers: [{ key: "Content-Security-Policy", value: SAFE_FRAME }] },
      { source: "/app/:path*", headers: [{ key: "Content-Security-Policy", value: SAFE_FRAME }] },
      { source: "/:p(manifest.json|app/manifest.json)", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Access-Control-Allow-Methods", value: "GET" }, { key: "Access-Control-Allow-Headers", value: "X-Requested-With, content-type, Authorization" }] },
      { source: "/embed/:path*", headers: [{ key: "Content-Security-Policy", value: csp("frame-ancestors *") }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
      // Public API v1: open to any origin, read-only.
      { source: "/api/v1/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" }] },
      { source: "/widget.js", headers: [{ key: "Cache-Control", value: "public, max-age=3600" }, { key: "Access-Control-Allow-Origin", value: "*" }] }
    ];
  },
  // Stable, versioned public paths for builders; each maps to the app's own read endpoint.
  async rewrites() {
    return [
      { source: "/api/v1/risk", destination: "/api/risk" },
      { source: "/api/v1/risk/:coin", destination: "/api/risk/:coin" },
      { source: "/api/v1/rates", destination: "/api/rates" },
      { source: "/api/v1/rates/history", destination: "/api/rates/history" },
      { source: "/api/v1/rates/impact", destination: "/api/rates/impact" },
      { source: "/api/v1/changes", destination: "/api/changes" },
      { source: "/api/v1/oracles", destination: "/api/oracles" },
      { source: "/api/v1/bad-debt", destination: "/api/bad-debt" },
      { source: "/api/v1/vault-stress", destination: "/api/vault-stress" },
      { source: "/api/v1/revenue", destination: "/api/revenue" },
      { source: "/api/v1/liquidators", destination: "/api/liquidators" },
      { source: "/api/v1/incidents", destination: "/api/incidents" },
      { source: "/api/v1/pending", destination: "/api/pending" },
      { source: "/api/v1/sandbox", destination: "/api/sandbox" },
      { source: "/api/v1/curators", destination: "/api/curators" },
      { source: "/api/v1/vault", destination: "/api/vault" },
      { source: "/api/v1/webhooks", destination: "/api/webhooks" },
      { source: "/api/v1/webhooks/:path*", destination: "/api/webhooks/:path*" },
      { source: "/api/v1/real-yield", destination: "/api/real-yield" },
      { source: "/api/v1/grades", destination: "/api/grades" },
      { source: "/api/v1/cascade", destination: "/api/cascade" },
      { source: "/api/v1/yields", destination: "/api/lend" },
      { source: "/api/v1/fixed-yield", destination: "/api/pendle" },
      { source: "/api/v1/morpho", destination: "/api/morpho" },
      { source: "/api/v1/funding", destination: "/api/funding" },
      { source: "/api/v1/radar", destination: "/api/radar" }
    ];
  }
};
export default nextConfig;
