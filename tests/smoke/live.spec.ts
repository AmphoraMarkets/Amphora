import { expect, test } from "@playwright/test";

/**
 * Hourly test of the live site, run by .github/workflows/smoke.yml against production. Read-only: no wallet,
 * no transactions. Each test is one thing a visitor does; a failure names what broke.
 */
test.describe.configure({ retries: 1 });

test("landing loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Open app/ }).first()).toBeVisible();
});

test("borrow shows live lender offers", async ({ page }) => {
  await page.goto("/app/borrow");
  await expect(page.getByRole("button", { name: /Borrow here/ }).first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/Safe limit from depth/)).toBeVisible({ timeout: 30_000 });
});

test("earn shows strategies", async ({ page }) => {
  await page.goto("/app/earn");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.getByText(/did not load/)).toHaveCount(0, { timeout: 20_000 });
});

test("quick search finds a market", async ({ page }) => {
  await page.goto("/app/markets");
  await page.getByRole("button", { name: /Search/ }).click();
  await page.getByRole("combobox", { name: "Search pages and markets" }).fill("hype");
  await expect(page.getByRole("option").first()).toContainText("HYPE", { timeout: 20_000 });
});

test("public API answers", async ({ request }) => {
  const risk = await (await request.get("/api/v1/risk")).json();
  expect(risk.assets?.length).toBeGreaterThan(3);
  const rates = await (await request.get("/api/v1/rates?collateral=HYPE&borrow=USDC")).json();
  expect(rates.quotes?.length).toBeGreaterThan(0);
  expect((await request.get("/openapi.json")).ok()).toBeTruthy();
});

test("share images render", async ({ request }) => {
  for (const u of ["/opengraph-image", "/api/card?t=plan&collateral=HYPE&borrow=USDC&amount=100&ltv=35"]) {
    const r = await request.get(u);
    expect(r.ok(), u).toBeTruthy();
    expect(r.headers()["content-type"], u).toContain("image/png");
  }
});

test("status page is up", async ({ page }) => {
  await page.goto("/status");
  await expect(page.locator("h1").first()).toBeVisible();
});
