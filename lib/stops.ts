import { createWalletClient, http, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { MORPHO, STOPS, morphoAbi, stopsAbi, toParams } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { swapBuild, swapQuote } from "./swap";
import { launchGuard } from "./killSwitch";

/**
 * Stop-loss / take-profit keeper. Orders live on AmphoraStops; borrowers register the loan here so the keeper watches
 * it. Every 5 minutes each registered order is checked against the market oracle (by the contract's own `triggered`)
 * and, when hit, the whole position is closed: all collateral sold, debt repaid, the rest returned in the loan token.
 */
const LIST = "stops/orders-v1.json";

export async function readStops(): Promise<string[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as string[]) : []; } catch { return []; }
}
export async function registerStop(user: Address, market: Hex, client: PublicClient = evm as unknown as PublicClient) {
  if (!STOPS || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Stop orders are not live yet." };
  const o = await client.readContract({ address: STOPS, abi: stopsAbi, functionName: "orders", args: [user, market] });
  if (!o[3]) return { error: "No order set on-chain for this loan." };
  const list = await readStops();
  const key = `${market.toLowerCase()}:${user.toLowerCase()}`;
  if (!list.includes(key)) {
    if (list.length >= 5000) return { error: "Watch list is full." };
    await put(LIST, JSON.stringify([...list, key]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  }
  return { ok: true };
}

export async function runStops(opts: { client?: PublicClient; send?: boolean; pairs?: { id: Hex; user: Address }[]; stops?: Address; key?: Hex } = {}) {
  const stops = opts.stops ?? (STOPS || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!stops || !key) return { skipped: "stop orders not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  const account = privateKeyToAccount(key);
  const list = opts.pairs ?? (await readStops()).map((k) => { const [id, user] = k.split(":"); return { id: id as Hex, user: user as Address }; });
  if (!list.length) return { orders: 0, results: [] };
  const mk = new Map((await morphoMarkets()).map((m) => [m.id.toLowerCase(), m]));
  const live = list.filter((p) => mk.has(p.id.toLowerCase()));
  const hit = await client.multicall({ allowFailure: true, contracts: live.map((p) => ({ address: stops, abi: stopsAbi, functionName: "triggered" as const, args: [toParams(mk.get(p.id.toLowerCase())!.params), p.user] as const })) });
  const results: { user: string; market: string; status: string; hash?: string }[] = [];
  for (const [i, p] of live.entries()) {
    if (hit[i].status !== "success" || hit[i].result !== true || results.length >= 5) continue;
    const m = mk.get(p.id.toLowerCase())!;
    try {
      const pos = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [p.id, p.user] });
      const coll = (pos as readonly bigint[])[2];
      const lim = await launchGuard(p.user, (Number(coll) / 10 ** m.collateral.decimals) * (m.collateral.priceUsd || 0)); // guarded launch (position value)
      if (lim) { results.push({ user: p.user, market: m.id, status: lim }); continue; }
      let done = false, why = "";
      for (const slip of [50, 100, 200]) {
        const { routeSummary } = await swapQuote(m.params.collateralToken, m.params.loanToken, coll);
        const tx = await swapBuild(routeSummary, stops, slip);
        const args = [toParams(m.params), p.user, tx.data as Hex] as const;
        try {
          const sim = await client.simulateContract({ account, address: stops, abi: stopsAbi, functionName: "execute", args });
          if (!opts.send) { results.push({ user: p.user, market: m.id, status: "simulated" }); done = true; break; }
          const est = await client.estimateContractGas({ account, address: stops, abi: stopsAbi, functionName: "execute", args });
          const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
          const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
          const rc = await client.waitForTransactionReceipt({ hash });
          results.push({ user: p.user, market: m.id, status: rc.status, hash }); done = true; break;
        } catch (e) { why = String((e as Error).message).match(/reverted with the following (?:reason|signature):\s*\n?([^\n]{0,40})/)?.[1]?.trim() ?? ""; /* stale route or a sale under the borrower's limit: re-quote */ }
      }
      if (!done) results.push({ user: p.user, market: m.id, status: `not executable: the sale would be worse than the borrower's slippage${why ? ` (${why})` : ""}` });
    } catch (e) { results.push({ user: p.user, market: m.id, status: `failed: ${String((e as Error).message).slice(0, 120)}` }); }
  }
  return { orders: live.length, results };
}
