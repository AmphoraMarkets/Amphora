import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Look checks on phone (@mobile) and desktop. Live numbers change every run, so these test the layout, not pixels:
 * no sideways scroll, no clipped headings, one top bar and footer where they belong, nothing hidden under the bar,
 * and no WCAG A/AA issues. A full-page screenshot of every page is attached to the report for a quick look.
 */
const PUBLIC = ["/", "/launch", "/compare", "/compare/hyperlend-vs-hypurrfi", "/terms", "/privacy", "/help", "/status", "/radar", "/security", "/changelog", "/vaults", "/widget", "/does-not-exist"];
const APP = ["/app?demo=1", "/app/borrow", "/app/earn", "/app/markets", "/app/swap"];

async function settle(page: import("@playwright/test").Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("domcontentloaded");
  await page.waitForTimeout(3500);
}

for (const path of [...PUBLIC, ...APP]) {
  test(`${path} layout holds @mobile`, async ({ page }, info) => {
    await settle(page, path);
    const m = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const clipped = [...document.querySelectorAll("h1, h2, .serif")]
        .filter((e) => (e as HTMLElement).offsetParent && e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.textContent?.trim().slice(0, 40));
      const wide = [...document.querySelectorAll("body *")]
        .filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.right > vw + 1 && s.position !== "fixed" && !e.closest("[data-scroll-x], .marquee, [aria-hidden='true']"); })
        .slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${(e as HTMLElement).className?.toString().slice(0, 30)}`);
      const header = document.querySelector("header");
      const h1 = document.querySelector("h1");
      const covered = header && h1 && getComputedStyle(header).position === "sticky" && h1.getBoundingClientRect().top < header.getBoundingClientRect().bottom - 1;
      return { scrollW: document.documentElement.scrollWidth, vw, clipped, wide, headers: document.querySelectorAll("header").length, footers: document.querySelectorAll("footer").length, covered };
    });
    await info.attach("page", { body: await page.screenshot({ fullPage: true, type: "jpeg", quality: 70 }), contentType: "image/jpeg" });
    expect(m.scrollW, `sideways scroll from: ${m.wide.join(", ")}`).toBeLessThanOrEqual(m.vw + 1);
    expect(m.clipped, "headings cut off").toEqual([]);
    expect(m.covered, "first heading sits under the top bar").toBeFalsy();
    expect(m.headers, "one top bar").toBe(1);
    expect(m.footers, path.startsWith("/app") ? "app has no site footer" : "one site footer").toBe(path.startsWith("/app") ? 0 : 1);
  });

  test(`${path} accessibility @mobile`, async ({ page }) => {
    await settle(page, path);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" ; ")}`)).toEqual([]);
  });
}

test("phone menu works from the keyboard @mobile", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone menu only");
  await settle(page, "/help");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
});

test.describe("dark mode", () => {
  test.use({ colorScheme: "dark" });
  for (const path of ["/", "/launch", "/status", "/help", "/app?demo=1", "/app/markets"]) {
    test(`${path} accessibility in dark @mobile`, async ({ page }) => {
      await settle(page, path);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" ; ")}`)).toEqual([]);
    });
  }
});

test("quick search opens a market and a page @mobile", async ({ page }) => {
  await settle(page, "/app/borrow");
  await page.getByRole("button", { name: /Search/ }).click();
  await page.getByRole("combobox", { name: "Search pages and markets" }).fill("revoke");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/permissions/);
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search pages and markets" }).fill("hype");
  await expect(page.getByRole("option").first()).toContainText("HYPE");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/markets\/HYPE/);
});

test.describe("tablet", () => {
  test.use({ viewport: { width: 768, height: 1024 }, isMobile: false, hasTouch: true });
  for (const path of ["/", "/app?demo=1", "/app/borrow", "/app/earn"]) {
    test(`${path} fits a tablet @mobile`, async ({ page }) => {
      await settle(page, path);
      const m = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const bar = document.querySelector("header");
        const cut = bar ? [...bar.querySelectorAll("a, button")].filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && s.display !== "none" && r.right > vw + 1; }).length : 0;
        return { scrollW: document.documentElement.scrollWidth, vw, cut };
      });
      expect(m.scrollW).toBeLessThanOrEqual(m.vw + 1);
      expect(m.cut, "top bar controls cut off").toBe(0);
    });
  }
});
