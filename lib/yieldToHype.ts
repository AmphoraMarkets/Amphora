import { createWalletClient, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm, sendTransport } from "./onchain";
import { gasGuard } from "./gasGuard";
import { swapBuild, swapQuote } from "./swap";
import { logAction } from "./keeperLog";
import { canaryAllows } from "./killSwitch";

/**
 * Keeper for AmphoraYieldToHype ("principal stays, interest buys HYPE"). For each enrolled lender whose plan is due
 * and whose interest is above their minimum, quote interest → WHYPE through the fixed router (paid to the contract),
 * and call harvest. The contract re-checks everything (only interest, oracle floor, once per period).
 */
import { YIELD_TO_HYPE, WHYPE, yieldToHypeAbi } from "./yieldToHypeAbi";
export { YIELD_TO_HYPE, WHYPE, yieldToHypeAbi };
const vaultAbi = parseAbi(["function asset() view returns (address)"]);

const LIST = "yield-to-hype/v1.json";
export async function readY2HUsers(): Promise<Address[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Address[]) : []; } catch { return []; }
}
export async function registerY2H(user: Address) {
  if (!YIELD_TO_HYPE || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Not live yet." };
  const list = await readY2HUsers();
  if (list.some((u) => u.toLowerCase() === user.toLowerCase())) return { ok: true };
  if (list.length >= 5000) return { error: "List is full." };
  await put(LIST, JSON.stringify([...list, user]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { ok: true };
}

export async function runYieldToHype(opts: { client?: PublicClient; send?: boolean; users?: Address[]; contract?: Address; key?: Hex } = {}) {
  const c = opts.contract ?? (YIELD_TO_HYPE || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!c || !key) return { skipped: "Yield to HYPE not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const users = opts.users ?? (await readY2HUsers());
  const nowTs = Number((await client.getBlock()).timestamp);
  const results: { user: string; status: string; interest?: string; hype?: string }[] = [];
  for (const user of users) {
    try {
      const [vault, , minHarvest, every, last] = await client.readContract({ address: c, abi: yieldToHypeAbi, functionName: "plans", args: [user] });
      if (vault === "0x0000000000000000000000000000000000000000") continue;
      if (nowTs < Number(last) + Number(every)) continue;
      const y = await client.readContract({ address: c, abi: yieldToHypeAbi, functionName: "harvestable", args: [user] });
      if (y === 0n || y < minHarvest) continue;
      if (!(await canaryAllows(user))) { results.push({ user, status: "skipped: canary phase, this wallet is not on the test list" }); continue; }
      const asset = await client.readContract({ address: vault, abi: vaultAbi, functionName: "asset" });
      // Quote a hair under the interest: share rounding can leave the contract 1 unit short of `y`.
      const q = await swapQuote(asset, WHYPE, y - 1n);
      const b = await swapBuild(q.routeSummary, c, 100, nowTs + 1200);
      const minOut = (BigInt(b.amountOut) * 99n) / 100n;
      const args = [user, b.data, minOut] as const;
      await client.simulateContract({ account, address: c, abi: yieldToHypeAbi, functionName: "harvest", args });
      if (!opts.send) { results.push({ user, status: "simulated", interest: y.toString(), hype: b.amountOut }); continue; }
      const est = await client.estimateContractGas({ account, address: c, abi: yieldToHypeAbi, functionName: "harvest", args });
      const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: sendTransport(client as never, { timeout: 180_000 }) });
      const hash = await wallet.writeContract({ address: c, abi: yieldToHypeAbi, functionName: "harvest", args, gas: (est * 14n) / 10n, chain: client.chain ?? hyperEvm });
      const st = (await client.waitForTransactionReceipt({ hash })).status + ` ${hash}`;
      results.push({ user, status: st, interest: y.toString(), hype: b.amountOut });
      await logAction(user, "yieldToHype", `Interest to HYPE: ${(Number(y) / 1e6).toFixed(2)} of interest bought ${(Number(b.amountOut) / 1e18).toFixed(4)} HYPE`, st).catch(() => {});
    } catch (e) {
      results.push({ user, status: `not now: ${String((e as Error).message).slice(0, 100)}` });
    }
  }
  return { checked: users.length, results };
}
