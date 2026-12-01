import { expect, test } from "@playwright/test";
import { ACCOUNT, connect, erc20Balance, fund, installWallet, rpc } from "./wallet";

const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD"; // holds plenty of USDC on HyperEVM

test.describe.configure({ timeout: 360_000 });

test.beforeAll(async () => { await fund({ address: USDC, holder: MORPHO, amount: 2_000n * 10n ** 6n }); });

test("connect the wallet and see the dashboard", async ({ page }) => {
  await installWallet(page);
  await page.goto("/app");
  await connect(page);
  await expect(page.getByText(/Loans across lenders/i)).toBeVisible();
});

test("swap HYPE to USDC (one step at a time)", async ({ page }) => {
  await installWallet(page);
  await page.goto("/app/swap");
  await connect(page);
  const before = await erc20Balance(USDC);
  await expect(async () => {
    await page.getByLabel("Amount to pay").fill("1");
    await expect(page.getByLabel("Amount to pay")).toHaveValue("1", { timeout: 2000 });
    await expect(page.getByText(/Balance [1-9]/)).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60_000 });
  const go = page.getByRole("button", { name: /^Swap to USDC/ });
  // A live route can go stale against fork state (or the fork's upstream RPC can rate-limit): one fresh retry.
  for (let i = 0; i < 2; i++) {
    await expect(go).toBeEnabled({ timeout: 45_000 });
    await go.click();
    const done = await page.getByText(/Swapped\./).waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
    if (done) break;
  }
  await expect(page.getByText(/Swapped\./)).toBeVisible();
  expect(await erc20Balance(USDC)).toBeGreaterThan(before);
});

test("lend USDC at the best open rate with a batching wallet (approve + supply in one prompt)", async ({ page }, info) => {
  test.setTimeout(300_000);
  await installWallet(page, { batch: true });
  await page.goto("/app/earn?tab=pools&asset=USDC");
  await connect(page);
  // The best open offer (a pool or a vault): which one leads depends on live rates.
  await page.getByRole("button", { name: "Lend", exact: true }).first().click({ timeout: 90_000 });
  const before = await erc20Balance(USDC);
  await page.locator("#lnd").fill("100");
  await page.getByRole("button", { name: "Supply" }).click();
  // A Morpho vault supply touches many markets: on a cold fork every slot comes from the upstream RPC, so allow time.
  await expect(page.getByText(/^Supplied\./)).toBeVisible({ timeout: 180_000 });
  // On a retry the first attempt's approval may already be on the fork, leaving a single supply step.
  await expect(page.getByText(info.retry ? /Signed together with the other steps|Approve USDC \(not needed\)/ : "Signed together with the other steps").first()).toBeVisible();
  expect(before - (await erc20Balance(USDC))).toBe(100n * 10n ** 6n);
});

test("a step that would revert is stopped before the wallet opens", async ({ page }) => {
  await installWallet(page);
  await page.goto("/app/earn?tab=pools&asset=USDC");
  await connect(page);
  await page.getByRole("button", { name: "Lend", exact: true }).first().click({ timeout: 90_000 });
  // More than the wallet holds: the button refuses before anything is signed.
  await page.locator("#lnd").fill("100000000");
  await expect(page.getByRole("button", { name: /not enough|Insufficient|more than/i })).toBeDisabled();
  void ACCOUNT; void rpc;
});

test("turn Morpho soft liquidation on for a loan", async ({ page }) => {
  // Open a small kHYPE → USDC Morpho loan for the test account straight on the fork.
  const KHYPE = "0xfD739d4e423301CE9385c1fb8850539D657C296D";
  const market = { id: "0x96c47d3797394dd25e33f814216793a89d2e6edcc54d1dac3ab4c2b2d82a73b9", oracle: "0x3939328B1Ca39683eF2C5EFBbEd14798F58c5283", irm: "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483", lltv: 770000000000000000n };
  const { encodeFunctionData, parseAbi } = await import("viem");
  const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
  const abi = parseAbi([`function supplyCollateral(${MP},uint256,address,bytes)`, `function borrow(${MP},uint256,uint256,address,address) returns (uint256,uint256)`, "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)", "function isAuthorized(address,address) view returns (bool)"]);
  const params = { loanToken: USDC as `0x${string}`, collateralToken: KHYPE as `0x${string}`, oracle: market.oracle as `0x${string}`, irm: market.irm as `0x${string}`, lltv: market.lltv };
  const send = async (from: string, to: string, data: string) => {
    await rpc("hardhat_impersonateAccount", [from]); await rpc("hardhat_setBalance", [from, "0xDE0B6B3A7640000"]);
    const h = await rpc<string>("eth_sendTransaction", [{ from, to, data }]);
    const rc = await rpc<{ status: string }>("eth_getTransactionReceipt", [h]); if (rc.status !== "0x1") throw new Error("setup tx failed");
  };
  await send(MORPHO, KHYPE, encodeFunctionData({ abi, functionName: "transfer", args: [ACCOUNT, 10n ** 19n] }));
  await send(ACCOUNT, KHYPE, encodeFunctionData({ abi, functionName: "approve", args: [MORPHO, 10n ** 19n] }));
  await send(ACCOUNT, MORPHO, encodeFunctionData({ abi, functionName: "supplyCollateral", args: [params, 10n ** 19n, ACCOUNT, "0x"] }));
  await send(ACCOUNT, MORPHO, encodeFunctionData({ abi, functionName: "borrow", args: [params, 100n * 10n ** 6n, 0n, ACCOUNT, ACCOUNT] }));

  await installWallet(page, { batch: true });
  await page.goto("/app");
  await connect(page);
  // Server-side Morpho reads go through the fork and can be slow on a cold one: reload until the loan shows.
  const softBtn = page.getByRole("button", { name: /Soft liquidation (on|off)/ }).first();
  // Loan tools sit in a collapsed "Protect, move, automate or close" menu on each loan card.
  const tools = page.getByRole("button", { name: /Protect, move, automate or close/ }).first();
  await expect(async () => {
    if (!(await tools.isVisible())) { await page.reload(); await connect(page); }
    await expect(tools).toBeVisible({ timeout: 30_000 });
  }).toPass({ timeout: 180_000 });
  if ((await tools.getAttribute("aria-expanded")) !== "true") await tools.click();
  await expect(softBtn).toBeVisible({ timeout: 30_000 });
  await softBtn.click();
  // A reused fork may already have it on from an earlier run: switch it off first.
  const off = page.getByRole("button", { name: "Turn soft liquidation off" });
  if (await off.isVisible({ timeout: 10_000 }).catch(() => false)) { await off.click(); await expect(page.getByRole("button", { name: "Turn soft liquidation on" })).toBeVisible({ timeout: 90_000 }); }
  await page.getByRole("button", { name: "Turn soft liquidation on" }).click();
  await expect(page.getByRole("button", { name: "Turn soft liquidation off" })).toBeVisible({ timeout: 90_000 });
  const pre = "0x9946963b1E234a7431afaCc48BcCBc7EF9954a59"; // CREATE2 address computed by lib/preLiquidation for this market
  const on = await rpc<string>("eth_call", [{ to: MORPHO, data: encodeFunctionData({ abi, functionName: "isAuthorized", args: [ACCOUNT, pre] }) }, "latest"]);
  expect(BigInt(on)).toBe(1n);
});
