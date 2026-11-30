// First-load JavaScript budget (gzipped) for key routes, read from the last `next build`.
// Fails when a route grows past its limit, so speed work does not quietly regress. Usage: node scripts/jsBudget.mjs
import fs from "node:fs";
import zlib from "node:zlib";

// Limits sit ~7% above the sizes measured on 2026-11-30; raise one only on purpose.
const BUDGET_KB = { "/page": 130, "/app/page": 222, "/app/borrow/page": 199, "/app/earn/page": 186, "/launch/page": 122, "/status/page": 123 };
const m = JSON.parse(fs.readFileSync(".next/app-build-manifest.json", "utf8")).pages;
const gz = (f) => zlib.gzipSync(fs.readFileSync(".next/" + f)).length / 1024;
let bad = 0;
for (const [route, limit] of Object.entries(BUDGET_KB)) {
  const layouts = Object.keys(m).filter((k) => k.endsWith("/layout") && route.startsWith(k.slice(0, -"layout".length)));
  const files = new Set([...(m[route] ?? []), ...layouts.flatMap((l) => m[l])].filter((f) => f.endsWith(".js")));
  if (!m[route]) { console.log(`? ${route}: not in build`); bad++; continue; }
  const kb = [...files].reduce((a, f) => a + gz(f), 0);
  const ok = kb <= limit;
  if (!ok) bad++;
  console.log(`${ok ? "✓" : "✗"} ${route.replace(/\/page$/, "") || "/"}  ${kb.toFixed(1)} KB gz  (limit ${limit})`);
}
// Public pages must not preload the wallet app: every <Link> into /app outside the app sets prefetch={false}.
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith(".tsx") ? [`${d}/${e.name}`] : []));
const publicFiles = [...walk("app"), ...walk("components")].filter((f) => !/^(app\/app|components\/app|app\/embed)\//.test(f));
for (const f of publicFiles) {
  const hits = fs.readFileSync(f, "utf8").match(/<Link (?![^>]*prefetch)[^>]*href=(?:"\/app[^"]*"|\{`\/app[^`]*`\})/g);
  if (hits) { bad++; console.log(`✗ ${f}: link into /app without prefetch={false}`); }
}
process.exit(bad ? 1 : 0);
