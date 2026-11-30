import { expect, test } from "@playwright/test";
import { ACCOUNT, connect, installWallet, rpc } from "./wallet";

const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const KYBER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
const allowance = async () => BigInt(await rpc<string>("eth_call", [{ to: USDC, data: `0xdd62ed3e${ACCOUNT.slice(2).padStart(64, "0")}${KYBER.slice(2).toLowerCase().padStart(64, "0")}` }, "latest"]));

test.describe.configure({ timeout: 240_000 });

test("Permissions lists a live approval and revokes it", async ({ page }) => {
  // Give the test wallet a standing USDC approval to the swap router, the way a swap would.
  await rpc("hardhat_impersonateAccount", [ACCOUNT]);
  await rpc("hardhat_setBalance", [ACCOUNT, "0x56BC75E2D63100000"]);
  await rpc("eth_sendTransaction", [{ from: ACCOUNT, to: USDC, data: `0x095ea7b3${KYBER.slice(2).toLowerCase().padStart(64, "0")}${"f".repeat(64)}` }]);
  expect(await allowance()).toBeGreaterThan(0n);

  await installWallet(page);
  await page.goto("/app/permissions");
  await connect(page);
  await expect(page.getByText("KyberSwap router").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/Can move your USDC · unlimited/)).toBeVisible();
  await page.getByRole("button", { name: "Revoke", exact: true }).first().click();
  await expect(async () => expect(await allowance()).toBe(0n)).toPass({ timeout: 90_000 });
  await expect(page.getByText(/No standing permissions/)).toBeVisible({ timeout: 60_000 });
});

test("keeper limits endpoint answers for the loan menu", async ({ request }) => {
  const r = await request.get("/api/keeper-limits");
  expect(r.ok()).toBeTruthy();
  const j = await r.json();
  expect(typeof j.paused).toBe("boolean");
  expect("maxUsd" in j).toBeTruthy();
});
