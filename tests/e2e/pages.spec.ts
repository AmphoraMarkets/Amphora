import { expect, test } from "@playwright/test";

// Every public page renders without a client-side exception. @mobile runs these on a phone viewport too.
const PAGES: [string, RegExp][] = [
  ["/", /Launch app/i], ["/app", /Dashboard/i], ["/app/borrow", /Borrow|collateral/i], ["/app/earn", /Earn/i],
  ["/app/markets", /Markets?/i], ["/app/swap", /Swap on HyperEVM/i], ["/docs", /How Amphora/i], ["/help", /How to use Amphora/i],
  ["/changelog", /What.s new/i], ["/numbers", /Amphora in numbers/i], ["/radar", /radar/i], ["/security", /Security/i],
  ["/app/curate", /Build on Morpho/i], ["/stream", /Live, without polling/i], ["/safe", /Amphora inside your Safe/i],
  ["/embed/borrow?collateral=HYPE&borrow=USDC", /Borrow via Amphora/i], ["/widget", /Borrow widget/i], ["/app/receive", /Receive a loan/i], ["/app/permissions", /Permissions/i], ["/app/automations", /Your automations/i]
];

for (const [path, text] of PAGES) {
  test(`${path} renders @mobile`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(path);
    await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    expect(errors, errors.join("\n")).toEqual([]);
  });
}

test("demo mode shows a sample portfolio without a wallet @mobile", async ({ page }) => {
  await page.goto("/app?demo=1");
  await expect(page.getByText("Demo portfolio.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Tracked value")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/What if prices drop/i)).toBeVisible();
  await page.getByRole("button", { name: "Exit demo" }).click();
  await expect(page.getByText(/Connect to see your/i)).toBeVisible();
});

test("help entries open from an error link", async ({ page }) => {
  await page.goto("/help#err-gas");
  await expect(page.locator("details#err-gas")).toHaveAttribute("open", "");
});

test("backtest a loan from the borrow page", async ({ page }) => {
  await page.goto("/app/borrow");
  await page.getByRole("button", { name: /Backtest this loan/ }).click({ timeout: 60_000 });
  await expect(page.getByText(/Survived|Liquidated/).first()).toBeVisible({ timeout: 90_000 });
});
