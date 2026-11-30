import { createWalletClient, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { MORPHO, morphoAbi, oracleAbi, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { PRE_LIQ_FACTORY, preLiqFactoryAbi, preLiquidation } from "./preLiquidation";
import { readIndex, morphoPair } from "./borrowerIndex";
import { swapBuild, swapQuote } from "./swap";
import { recordEarning } from "./revenue";

/**
 * Amphora's pre-liquidation keeper. Finds Morpho borrowers who turned on soft liquidation (authorized the market's
 * PreLiquidation contract) and whose LTV is between the soft line and the market LLTV, sizes the repayment to the
 * close factor allowed at that LTV, and runs it through AmphoraPreLiquidator, which swaps the seized collateral back
 * to the loan token in the same transaction. Every run is simulated first and skipped unless it pays for its gas.
 */
export const PRE_LIQUIDATOR = process.env.PRE_LIQUIDATOR as Address | undefined;
export const preLiquidatorAbi = parseAbi([
  "function run(address pl, address borrower, uint256 repaidShares, address collateral, address loan, bytes swap, uint256 minProfit) returns (uint256)"
]);

export type Candidate = {
  market: MorphoMarket; pl: Address; borrower: Address; ltv: number; preLltv: number; lltv: number;
  borrowShares: bigint; repaidShares: bigint; repaidAssets: bigint; seized: bigint; collateralUnits: bigint;
};

const W = 10n ** 18n;
const ORACLE_SCALE = 10n ** 36n;

/** Linear between the PreLiquidation parameters at preLltv and at lltv (as Morpho's contract does). */
export function interp(ltv: bigint, preLltv: bigint, lltv: bigint, a: bigint, b: bigint) {
  if (ltv <= preLltv) return a;
  if (ltv >= lltv) return b;
  return a + ((ltv - preLltv) * (b - a)) / (lltv - preLltv);
}

export async function findCandidates(client: PublicClient = evm as unknown as PublicClient, pairsOverride?: { id: Hex; user: Address }[]): Promise<Candidate[]> {
  const markets = await morphoMarkets();
  const setups = markets.map((m) => ({ m, pl: preLiquidation(m.id, m.params.oracle, m.params.lltv) })).filter((x) => x.pl);
  if (!setups.length) return [];
  const deployed = await client.multicall({ allowFailure: true, contracts: setups.map((x) => ({ address: PRE_LIQ_FACTORY, abi: preLiqFactoryAbi, functionName: "isPreLiquidation" as const, args: [x.pl!.address] as const })) });
  const live = setups.filter((_, i) => deployed[i].status === "success" && deployed[i].result === true);
  if (!live.length) return [];
  const byId = new Map(live.map((x) => [x.m.id.toLowerCase(), x]));
  const pairs = (pairsOverride ?? ((await readIndex())?.morpho ?? []).map(morphoPair)).filter((p) => byId.has(p.id.toLowerCase()));
  if (!pairs.length) return [];
  const auth = await client.multicall({ allowFailure: true, contracts: pairs.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized" as const, args: [p.user, byId.get(p.id.toLowerCase())!.pl!.address] as const })) });
  const authed = pairs.filter((_, i) => auth[i].status === "success" && auth[i].result === true);
  if (!authed.length) return [];
  const [pos, mk, px] = await Promise.all([
    client.multicall({ allowFailure: true, contracts: authed.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [p.id, p.user] as const })) }),
    client.multicall({ allowFailure: true, contracts: authed.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [p.id] as const })) }),
    client.multicall({ allowFailure: true, contracts: authed.map((p) => ({ address: byId.get(p.id.toLowerCase())!.m.params.oracle, abi: oracleAbi, functionName: "price" as const })) })
  ]);
  const out: Candidate[] = [];
  authed.forEach((p, i) => {
    if (pos[i].status !== "success" || mk[i].status !== "success" || px[i].status !== "success") return;
    const { m, pl } = byId.get(p.id.toLowerCase())!;
    const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
    const s = mk[i].result as readonly bigint[];
    const price = px[i].result as bigint;
    if (shares === 0n || coll === 0n) return;
    const debt = (shares * (s[2] + 1n) + (s[3] + 1000000n) - 1n) / (s[3] + 1000000n);
    const collInLoan = (coll * price) / ORACLE_SCALE;
    if (collInLoan === 0n) return;
    const ltv = (debt * W) / collInLoan;
    const { preLltv, preLCF1, preLCF2, preLIF1, preLIF2 } = pl!.params;
    const lltv = BigInt(m.params.lltv);
    if (ltv <= preLltv || ltv > lltv) return;
    const cf = interp(ltv, preLltv, lltv, preLCF1, preLCF2);
    const lif = interp(ltv, preLltv, lltv, preLIF1, preLIF2);
    // Stay a little under the allowed close factor so interest accrued before inclusion cannot push it over.
    const repaidShares = (shares * cf * 98n) / (W * 100n);
    const repaidAssets = (repaidShares * (s[2] + 1n) + (s[3] + 1000000n) - 1n) / (s[3] + 1000000n);
    const seized = (((repaidAssets * lif) / W) * ORACLE_SCALE) / price;
    if (repaidShares === 0n || seized === 0n) return;
    out.push({ market: m, pl: pl!.address, borrower: p.user, ltv: Number(ltv) / 1e18, preLltv: Number(preLltv) / 1e18, lltv: Number(lltv) / 1e18, borrowShares: shares, repaidShares, repaidAssets, seized, collateralUnits: coll });
  });
  return out.sort((a, b) => b.ltv - a.ltv);
}

/** Builds the keeper call for one candidate: a swap of slightly less than the seized collateral (dust is swept). */
export async function buildRun(c: Candidate, liquidator: Address, minProfitBps = 20, slippageBps = 100) {
  const amountIn = (c.seized * 995n) / 1000n;
  const { routeSummary } = await swapQuote(c.market.params.collateralToken, c.market.params.loanToken, amountIn);
  const tx = await swapBuild(routeSummary, liquidator, slippageBps);
  const out = BigInt(tx.amountOut);
  const expected = out > c.repaidAssets ? out - c.repaidAssets : 0n;
  const minProfit = (c.repaidAssets * BigInt(minProfitBps)) / 10_000n;
  return { swap: tx.data, expectedProfit: expected, minProfit, args: [c.pl, c.borrower, c.repaidShares, c.market.params.collateralToken, c.market.params.loanToken, tx.data, minProfit] as const };
}

/** One keeper pass: simulate every candidate and send the ones that clear `minProfit` and gas. */
export async function runKeeper(opts: { client?: PublicClient; send?: boolean; pairs?: { id: Hex; user: Address }[]; liquidator?: Address; key?: Hex } = {}) {
  const liquidator = opts.liquidator ?? PRE_LIQUIDATOR;
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!liquidator || !key) return { skipped: "keeper not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  const account = privateKeyToAccount(key);
  const cands = await findCandidates(client, opts.pairs);
  const results: { borrower: string; market: string; ltv: number; status: string; hash?: string; profit?: string }[] = [];
  for (const c of cands.slice(0, 5)) {
    try {
      // A route can go stale between quote and simulation: rebuild it up to three times, widening slippage.
      const simulate = (args: Awaited<ReturnType<typeof buildRun>>["args"]) => client.simulateContract({ account, address: liquidator, abi: preLiquidatorAbi, functionName: "run", args });
      let b: Awaited<ReturnType<typeof buildRun>> | null = null, sim: Awaited<ReturnType<typeof simulate>> | null = null, lastErr: unknown = null;
      for (const slip of [100, 200, 300]) {
        b = await buildRun(c, liquidator, 20, slip);
        if (b.expectedProfit < b.minProfit) break;
        try { sim = await simulate(b.args); break; }
        catch (e) { lastErr = e; }
      }
      if (b && b.expectedProfit < b.minProfit) { results.push({ borrower: c.borrower, market: c.market.id, ltv: c.ltv, status: "unprofitable" }); continue; }
      if (!sim) throw lastErr ?? new Error("simulation failed");
      if (!opts.send) { results.push({ borrower: c.borrower, market: c.market.id, ltv: c.ltv, status: "simulated", profit: String(sim.result) }); continue; }
      const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
      // Aggregator routes touch many pools; the estimate is often tight, so send with headroom.
      const est = await client.estimateContractGas({ account, address: liquidator, abi: preLiquidatorAbi, functionName: "run", args: b!.args });
      const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
      const rc = await client.waitForTransactionReceipt({ hash });
      if (rc.status === "success") { const amt = Number(sim.result) / 10 ** c.market.loan.decimals; await recordEarning({ kind: "soft-liquidation", tx: hash, market: `${c.market.collateral.symbol}/${c.market.loan.symbol}`, earnedUsd: amt * (c.market.loan.priceUsd || 1), token: c.market.loan.symbol, amount: amt }, rc); }
      results.push({ borrower: c.borrower, market: c.market.id, ltv: c.ltv, status: rc.status, hash, profit: String(sim.result) });
    } catch (e) {
      results.push({ borrower: c.borrower, market: c.market.id, ltv: c.ltv, status: `failed: ${String((e as Error).message).slice(0, 120)}` });
    }
  }
  return { candidates: cands.length, results };
}
