import { expect, type Page } from "@playwright/test";

export const FORK = process.env.E2E_FORK_RPC ?? "http://127.0.0.1:8545";
export const ACCOUNT = "0x00000000000000000000000000000000000e2e01";

let id = 1;
/** JSON-RPC to the fork. The fork's upstream RPC can rate-limit a cold read; those are retried with backoff. */
export async function rpc<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(FORK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) });
    const j = (await r.json()) as { result?: T; error?: { message: string } };
    if (!j.error) return j.result as T;
    if (attempt < 6 && /rate limit|429|timeout/i.test(j.error.message)) { await new Promise((res) => setTimeout(res, 1500 * (attempt + 1))); continue; }
    throw new Error(`${method}: ${j.error.message}`);
  }
}

const pad = (a: string) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
export async function erc20Balance(token: string, who = ACCOUNT) {
  return BigInt(await rpc<string>("eth_call", [{ to: token, data: `0x70a08231${pad(who)}` }, "latest"]));
}
/** Funds the test account with HYPE, and with an ERC-20 taken from a large holder (impersonated on the fork). */
export async function fund(token?: { address: string; holder: string; amount: bigint }) {
  await rpc("hardhat_impersonateAccount", [ACCOUNT]);
  await rpc("hardhat_setBalance", [ACCOUNT, "0x" + (100n * 10n ** 18n).toString(16)]);
  if (!token) return;
  await rpc("hardhat_impersonateAccount", [token.holder]);
  await rpc("hardhat_setBalance", [token.holder, "0xDE0B6B3A7640000"]);
  const data = `0xa9059cbb${pad(ACCOUNT)}${token.amount.toString(16).padStart(64, "0")}`;
  const hash = await rpc<string>("eth_sendTransaction", [{ from: token.holder, to: token.address, data }]);
  const rc = await rpc<{ status: string }>("eth_getTransactionReceipt", [hash]);
  if (rc?.status !== "0x1") throw new Error("funding transfer failed");
}

/**
 * Installs a browser wallet (EIP-1193 + EIP-6963) that forwards everything to the fork and signs as ACCOUNT.
 * `batch: true` also answers EIP-5792 (wallet_getCapabilities / wallet_sendCalls / wallet_getCallsStatus).
 */
export async function installWallet(page: Page, opts: { batch?: boolean } = {}) {
  await page.addInitScript(({ rpcUrl, account, batch }) => {
    let n = 1;
    const call = async (method: string, params: unknown[] = []) => {
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: n++, method, params }) });
        const j = await r.json();
        if (!j.error) return j.result;
        if (attempt < 6 && /rate limit|429|timeout/i.test(String(j.error.message))) { await new Promise((res) => setTimeout(res, 1500 * (attempt + 1))); continue; }
        throw Object.assign(new Error(j.error.message), { code: j.error.code ?? -32603, data: j.error.data });
      }
    };
    const bundles = new Map<string, string[]>();
    const listeners: Record<string, ((x: unknown) => void)[]> = {};
    const provider = {
      isE2E: true,
      on: (e: string, f: (x: unknown) => void) => { (listeners[e] ??= []).push(f); },
      removeListener: (e: string, f: (x: unknown) => void) => { listeners[e] = (listeners[e] ?? []).filter((x) => x !== f); },
      request: async ({ method, params }: { method: string; params?: unknown[] }) => {
        switch (method) {
          case "eth_requestAccounts": case "eth_accounts": return [account];
          case "eth_chainId": return "0x3e7";
          case "net_version": return "999";
          case "wallet_switchEthereumChain": case "wallet_addEthereumChain": case "wallet_watchAsset": return null;
          case "wallet_requestPermissions": case "wallet_getPermissions": return [{ parentCapability: "eth_accounts" }];
          case "wallet_getCapabilities":
            if (!batch) throw Object.assign(new Error("Method not supported"), { code: 4200 });
            return { "0x3e7": { atomic: { status: "supported" } } };
          case "wallet_sendCalls": {
            if (!batch) throw Object.assign(new Error("Method not supported"), { code: 4200 });
            const p = (params as { calls: { to: string; data?: string; value?: string }[] }[])[0];
            const hashes: string[] = [];
            for (const c of p.calls) hashes.push(await call("eth_sendTransaction", [{ from: account, to: c.to, data: c.data ?? "0x", value: c.value ?? "0x0" }]));
            const bid = "0x" + Math.random().toString(16).slice(2).padEnd(64, "0");
            bundles.set(bid, hashes);
            return { id: bid };
          }
          case "wallet_getCallsStatus": {
            const hashes = bundles.get((params as string[])[0]) ?? [];
            const receipts = await Promise.all(hashes.map((h) => call("eth_getTransactionReceipt", [h])));
            const ok = receipts.every((r) => r?.status === "0x1");
            return { version: "2.0.0", id: (params as string[])[0], chainId: "0x3e7", atomic: true, status: ok ? 200 : 500, receipts: receipts.map((r) => ({ logs: r.logs, status: r.status, blockHash: r.blockHash, blockNumber: r.blockNumber, gasUsed: r.gasUsed, transactionHash: r.transactionHash })) };
          }
          case "eth_sendTransaction": {
            const tx = { ...(params as Record<string, unknown>[])[0], from: account };
            return call("eth_sendTransaction", [tx]);
          }
          default: return call(method, params ?? []);
        }
      }
    };
    (window as unknown as { ethereum: unknown }).ethereum = provider;
    const info = { uuid: "6f1a0e2e-0000-4000-8000-00000000e2e0", name: "E2E Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'/%3E", rdns: "test.amphora.e2e" };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, { rpcUrl: FORK, account: ACCOUNT, batch: !!opts.batch });
}

export async function connect(page: Page) {
  const connected = page.getByRole("button", { name: /Wallet 0x/i }).first();
  const picker = page.getByRole("dialog", { name: "Connect a wallet" });
  // Retry until the app has hydrated; the wallet may also reconnect on its own (it already exposes an account).
  await expect(async () => {
    if (await connected.isVisible()) return;
    if (!(await picker.isVisible())) await page.getByRole("button", { name: /^connect$/i }).filter({ visible: true }).first().click({ timeout: 3000 });
    await picker.getByRole("button", { name: /E2E Wallet|Browser wallet/ }).first().click({ timeout: 3000 });
    await expect(connected).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60_000 });
}
