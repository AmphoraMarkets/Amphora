import { createWalletClient, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { AAVE_GUARD, AAVE_MARKETS, aaveGuardAbi, dataProviderAbi, poolAbi, reserveTokensAbi } from "./aave";
import { swapBuild, swapQuote } from "./swap";
import { logAction } from "./keeperLog";

/**
 * Keeper for AmphoraAaveGuard (HyperLend / HypurrFi). Borrowers register a guard (pool, collateral, debt) after
 * setting it on-chain. Every 5 minutes: if the loan's health factor is at or under the trigger, sell just enough
 * collateral to get back to the target; if the collateral's oracle price crossed the stop or take price, close the loan.
 */
const LIST = "aave-guard/v1.json";
type Item = { user: Address; lender: string; coll: Address; debt: Address };
const decAbi = parseAbi(["function decimals() view returns (uint8)", "function balanceOf(address) view returns (uint256)"]);

export async function readGuards(): Promise<Item[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Item[]) : []; } catch { return []; }
}
export async function registerGuard(it: Item, client: PublicClient = evm as unknown as PublicClient) {
  if (!AAVE_GUARD || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Not live yet." };
  const m = AAVE_MARKETS[it.lender];
  if (!m) return { error: "Unknown lender." };
  const k = await client.readContract({ address: AAVE_GUARD, abi: aaveGuardAbi, functionName: "key", args: [m.pool, it.coll, it.debt] });
  const g = await client.readContract({ address: AAVE_GUARD, abi: aaveGuardAbi, functionName: "guards", args: [it.user, k] });
  if (!g[5]) return { error: "No guard set on-chain." };
  const list = (await readGuards()).filter((x) => !(x.user.toLowerCase() === it.user.toLowerCase() && x.lender === it.lender && x.coll.toLowerCase() === it.coll.toLowerCase() && x.debt.toLowerCase() === it.debt.toLowerCase()));
  if (list.length >= 5000) return { error: "List is full." };
  await put(LIST, JSON.stringify([...list, it]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { ok: true };
}

export async function runAaveGuard(opts: { client?: PublicClient; send?: boolean; items?: Item[]; guard?: Address; key?: Hex } = {}) {
  const guard = opts.guard ?? (AAVE_GUARD || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!guard || !key) return { skipped: "Aave guard not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  const account = privateKeyToAccount(key);
  const items = opts.items ?? (await readGuards());
  const results: { user: string; lender: string; action: string; status: string; hash?: string }[] = [];
  const send = async (functionName: "protect" | "close", args: readonly unknown[]) => {
    const sim = await client.simulateContract({ account, address: guard, abi: aaveGuardAbi, functionName, args: args as never });
    if (!opts.send) return "simulated";
    const est = await client.estimateContractGas({ account, address: guard, abi: aaveGuardAbi, functionName, args: args as never });
    const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
    const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
    return (await client.waitForTransactionReceipt({ hash })).status + ` ${hash}`;
  };
  for (const it of items.slice(0, 200)) {
    const m = AAVE_MARKETS[it.lender];
    if (!m) continue;
    try {
      const k = await client.readContract({ address: guard, abi: aaveGuardAbi, functionName: "key", args: [m.pool, it.coll, it.debt] });
      const [g, hf, pc, pd] = await Promise.all([
        client.readContract({ address: guard, abi: aaveGuardAbi, functionName: "guards", args: [it.user, k] }),
        client.readContract({ address: guard, abi: aaveGuardAbi, functionName: "healthFactor", args: [m.pool, it.user] }),
        client.readContract({ address: guard, abi: aaveGuardAbi, functionName: "price", args: [m.pool, it.coll] }),
        client.readContract({ address: guard, abi: aaveGuardAbi, functionName: "price", args: [m.pool, it.debt] })
      ]);
      const [trigger, target, stop, take, slip, active] = g;
      if (!active) continue;
      const [aColl] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [it.coll] });
      const [dc, dd] = await Promise.all([client.readContract({ address: it.coll, abi: decAbi, functionName: "decimals" }), client.readContract({ address: it.debt, abi: decAbi, functionName: "decimals" })]);
      // 1. Stop / take: close the whole loan.
      if ((stop > 0n && pc <= stop) || (take > 0n && pc >= take)) {
        const all = await client.readContract({ address: aColl, abi: decAbi, functionName: "balanceOf", args: [it.user] });
        let st = "no route within slippage";
        for (const s of [50, 100, 200, 300, 500]) {
          if (s > slip && s !== 50) break;
          try { const { routeSummary } = await swapQuote(it.coll, it.debt, all); const tx = await swapBuild(routeSummary, guard, Math.min(s, slip)); st = await send("close", [it.user, m.pool, it.coll, it.debt, tx.data]); break; } catch { /* re-quote */ }
        }
        results.push({ user: it.user, lender: it.lender, action: take > 0n && pc >= take ? "take-profit" : "stop-loss", status: st });
        if (opts.send) await logAction(it.user, "aaveGuard", `${take > 0n && pc >= take ? "Take-profit" : "Stop-loss"}: closed your ${m.name} loan`, st);
        continue;
      }
      // 2. Protect: deleverage to the target health factor.
      if (trigger > 0n && hf <= trigger) {
        const acct = await client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [it.user] });
        const cfg = await client.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [it.coll] }) as readonly bigint[];
        const S = (Number(acct[0]) / 1e8) * (Number(acct[3]) / 1e4), D = Number(acct[1]) / 1e8, ltc = Number(cfg[2]) / 1e4;
        const t = Number(target) / 1e18, px = Number(pc) / 1e8;
        let disc = 0.005, st = "no route within slippage";
        // Size once with an assumed 0.5% discount, then re-size with the router's real one; retry stale routes.
        for (let i = 0; i < 4; i++) {
          const usdSell = (t * D - S) / (t * (1 - disc) - ltc);
          const w = BigInt(Math.floor((usdSell / px) * 10 ** dc));
          if (w <= 0n) break;
          const slipBps = Math.min([50, 50, 100, 200][i], slip);
          const { routeSummary } = await swapQuote(it.coll, it.debt, w);
          const tx = await swapBuild(routeSummary, guard, slipBps);
          const out = BigInt(tx.amountOut);
          disc = Math.max(0, 1 - (Number(out) / 10 ** dd) * (Number(pd) / 1e8) / usdSell);
          if (i === 0) continue;
          const repay = (out * BigInt(10_000 - slipBps - 20)) / 10_000n;
          try { st = await send("protect", [it.user, m.pool, it.coll, it.debt, repay, w, tx.data]); break; } catch (e) { st = `failed: ${String((e as Error).message).slice(0, 100)}`; }
        }
        results.push({ user: it.user, lender: it.lender, action: "protect", status: st });
        if (opts.send) await logAction(it.user, "aaveGuard", `Auto-protect: deleveraged your ${m.name} loan`, st);
      }
    } catch (e) { results.push({ user: it.user, lender: it.lender, action: "check", status: `failed: ${String((e as Error).message).slice(0, 100)}` }); }
  }
  return { watched: items.length, results };
}
