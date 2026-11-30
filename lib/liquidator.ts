import { createWalletClient, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { MORPHO, morphoAbi, oracleAbi, toParams, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { readIndex, morphoPair } from "./borrowerIndex";
import { swapBuild, swapQuote } from "./swap";
import { recordEarning } from "./revenue";

/**
 * Amphora's Morpho liquidation keeper (revenue). Every 5 minutes it checks every Morpho borrower in Amphora's index,
 * finds loans past their LLTV at the market's oracle, sizes the seizure Morpho allows (the whole debt, capped by the
 * collateral), quotes the collateral sale on KyberSwap and runs AmphoraLiquidator when the bonus left after the swap
 * clears a minimum. The bonus goes to the treasury.
 */
export const LIQUIDATOR = process.env.LIQUIDATOR as Address | undefined;
export const liquidatorAbi = parseAbi([
  "function run((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) m, address borrower, uint256 seizedAssets, bytes swapData, uint256 minProfit) returns (uint256)"
]);
const WAD = 10n ** 18n, ORACLE = 10n ** 36n;

/** Morpho's liquidation incentive factor: min(1.15, 1 / (1 − 0.3 × (1 − LLTV))), in WAD. */
export const lif = (lltv: bigint) => { const f = (WAD * WAD) / (WAD - (3n * (WAD - lltv)) / 10n); return f > 115n * 10n ** 16n ? 115n * 10n ** 16n : f; };

export type LiqCandidate = { market: MorphoMarket; borrower: Address; ltv: number; debt: bigint; coll: bigint; seized: bigint; repaid: bigint };

export async function findLiquidatable(client: PublicClient = evm as unknown as PublicClient, pairs?: { id: Hex; user: Address }[]): Promise<LiqCandidate[]> {
  const mk = new Map((await morphoMarkets()).map((m) => [m.id.toLowerCase(), m]));
  const list = (pairs ?? ((await readIndex())?.morpho ?? []).map(morphoPair)).filter((p) => mk.has(p.id.toLowerCase()));
  if (!list.length) return [];
  const ids = [...new Set(list.map((p) => p.id.toLowerCase()))];
  const [pos, st, px] = await Promise.all([
    client.multicall({ allowFailure: true, batchSize: 4096, contracts: list.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [p.id, p.user] as const })) }),
    client.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [id as Hex] as const })) }),
    client.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: mk.get(id)!.params.oracle, abi: oracleAbi, functionName: "price" as const })) })
  ]);
  const state = new Map(ids.map((id, i) => [id, { s: st[i].status === "success" ? (st[i].result as readonly bigint[]) : null, p: px[i].status === "success" ? (px[i].result as bigint) : null }]));
  const out: LiqCandidate[] = [];
  list.forEach((p, i) => {
    if (pos[i].status !== "success") return;
    const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
    const m = mk.get(p.id.toLowerCase())!, x = state.get(p.id.toLowerCase())!;
    if (!shares || !coll || !x.s || !x.p) return;
    const debt = (shares * (x.s[2] + 1n) + (x.s[3] + 1000000n) - 1n) / (x.s[3] + 1000000n);
    const value = (coll * x.p) / ORACLE;
    const lltv = BigInt(m.params.lltv);
    if (!value || debt * WAD <= value * lltv) return; // healthy
    // Seize what repays the whole debt (a hair under, so accrued interest cannot overshoot), capped by the collateral.
    const f = lif(lltv);
    let seized = (((debt * 995n) / 1000n) * f * ORACLE) / (WAD * x.p);
    if (seized > coll) seized = coll;
    const repaid = (((seized * x.p) / ORACLE) * WAD) / f;
    if (seized > 0n) out.push({ market: m, borrower: p.user, ltv: Number((debt * 10_000n) / value) / 1e4, debt, coll, seized, repaid });
  });
  return out.sort((a, b) => Number(b.repaid - a.repaid));
}

export async function runLiquidator(opts: { client?: PublicClient; send?: boolean; pairs?: { id: Hex; user: Address }[]; liquidator?: Address; key?: Hex; minProfitBps?: number } = {}) {
  const liquidator = opts.liquidator ?? LIQUIDATOR;
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!liquidator || !key) return { skipped: "liquidator not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  const account = privateKeyToAccount(key);
  const cands = await findLiquidatable(client, opts.pairs);
  const results: { borrower: string; market: string; ltv: number; status: string; profit?: string; hash?: string }[] = [];
  for (const c of cands.slice(0, 5)) {
    const base = { borrower: c.borrower, market: c.market.id, ltv: c.ltv };
    try {
      let done = false;
      for (const slip of [50, 100, 200]) {
        const { routeSummary } = await swapQuote(c.market.params.collateralToken, c.market.params.loanToken, c.seized);
        const tx = await swapBuild(routeSummary, liquidator, slip);
        const out = (BigInt(tx.amountOut) * BigInt(10_000 - slip)) / 10_000n;
        const minProfit = (c.repaid * BigInt(opts.minProfitBps ?? 30)) / 10_000n;
        if (out < c.repaid + minProfit) { results.push({ ...base, status: `unprofitable after swap (${(Number(out) / Number(c.repaid) * 100 - 100).toFixed(2)}% vs repay)` }); done = true; break; }
        const args = [toParams(c.market.params), c.borrower, c.seized, tx.data as Hex, minProfit] as const;
        try {
          const sim = await client.simulateContract({ account, address: liquidator, abi: liquidatorAbi, functionName: "run", args });
          if (!opts.send) { results.push({ ...base, status: "simulated", profit: String(sim.result) }); done = true; break; }
          const est = await client.estimateContractGas({ account, address: liquidator, abi: liquidatorAbi, functionName: "run", args });
          const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
          const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
          const rc = await client.waitForTransactionReceipt({ hash });
          if (rc.status === "success") { const amt = Number(sim.result) / 10 ** c.market.loan.decimals; await recordEarning({ kind: "liquidation", tx: hash, market: `${c.market.collateral.symbol}/${c.market.loan.symbol}`, earnedUsd: amt * (c.market.loan.priceUsd || 1), token: c.market.loan.symbol, amount: amt }, rc); }
          results.push({ ...base, status: rc.status, hash, profit: String(sim.result) }); done = true; break;
        } catch { /* stale route: re-quote with more slippage */ }
      }
      if (!done) results.push({ ...base, status: "failed after 3 routes" });
    } catch (e) {
      results.push({ ...base, status: `failed: ${String((e as Error).message).slice(0, 120)}` });
    }
  }
  return { candidates: cands.length, results };
}
