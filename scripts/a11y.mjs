// Accessibility check (axe, WCAG 2 A/AA) on key pages, phone and desktop, including the open phone menu.
// Usage: BASE=http://localhost:3000 node scripts/a11y.mjs   (fails on any violation)
import { chromium, devices } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const BASE = process.env.BASE ?? "http://localhost:3000";
const PAGES = ["/", "/help", "/status", "/security", "/app?demo=1", "/app/borrow", "/app/earn"];
const b = await chromium.launch();
let bad = 0;
for (const [dev, opts] of [["phone", devices["iPhone 13"]], ["desktop", { viewport: { width: 1280, height: 800 } }]]) {
  const ctx = await b.newContext(opts);
  for (const u of PAGES) {
    const p = await ctx.newPage();
    await p.goto(BASE + u, { timeout: 240000 }); await p.waitForTimeout(4000);
    if (dev === "phone" && u === "/") { await p.getByRole("button", { name: "Open menu" }).click(); await p.waitForTimeout(400); }
    const r = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa"]).analyze();
    for (const v of r.violations) { bad++; console.log(`✗ ${dev} ${u} ${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" ; ")}`); }
    if (!r.violations.length) console.log(`✓ ${dev} ${u}`);
    await p.close();
  }
}
await b.close();
process.exit(bad ? 1 : 0);
