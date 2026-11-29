import { parseAbi, type Hex } from "viem";
import { evm } from "./onchain";
import { MORPHO, morphoAbi, oracleAbi, type MorphoMarket } from "./morpho";
import { morphoMarkets, morphoVaults } from "./morphoApi";
import { readIndex, morphoPair } from "./borrowerIndex";
import { morphoApr } from "./rateImpact";
import type { RiskRow } from "./risk";
import type { Flag } from "./vaultFlags";
import { riskCoin } from "./vaultFlags";

/** Morpho market X-ray: one isolated market's settings, usage, who lends into it, who borrows, and how close they are. */
const irmAbi = parseAbi(["function rateAtTarget(bytes32 id) view returns (int256)"]);
const apy = (apr: number) => (Math.exp(apr) - 1) * 100;

export type MarketXray = {
  market: MorphoMarket; supplyUsd: number; borrowUsd: number; utilization: number; feePct: number;
  rateNow: number; rateAt90: number; rateAt100: number;
  vaults: { address: string; name: string; usd: number; share: number }[];
  borrowers: number; top: { owner: string; debtUsd: number; share: number; hf: number }[]; top5Share: number;
  nearLiq: { count: number; debtUsd: number }; underwater: { count: number; shortfallUsd: number };
  liquidations: { block: number; tx: string; borrower: string }[];
};

export async function marketXray(id: string): Promise<MarketXray | null> {
  const m = (await morphoMarkets()).find((x) => x.id.toLowerCase() === id.toLowerCase());
  if (!m) return null;
  const [st, rat, px, vaults, idx] = await Promise.all([
    evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [m.id as Hex] }),
    evm.readContract({ address: m.params.irm, abi: irmAbi, functionName: "rateAtTarget", args: [m.id as Hex] }).catch(() => 0n),
    evm.readContract({ address: m.params.oracle, abi: oracleAbi, functionName: "price" }),
    morphoVaults().catch(() => []),
    readIndex().catch(() => null)
  ]);
  const s = st as readonly bigint[];
  const lp = m.loan.priceUsd || 1, scale = 10 ** m.loan.decimals;
  const supply = Number(s[0]) / scale, borrow = Number(s[2]) / scale;
  const u = supply > 0 ? borrow / supply : 0;
  const r = Number(rat) / 1e18;
  const supplying = vaults.flatMap((v) => (v.alloc ?? []).filter((a) => a.marketId.toLowerCase() === m.id.toLowerCase() && a.usd >= 1).map((a) => ({ address: v.address, name: v.name, usd: a.usd, share: 0 })));
  supplying.forEach((x) => { x.share = supply > 0 ? x.usd / (supply * lp) : 0; });

  const users = (idx?.morpho ?? []).map(morphoPair).filter((p) => p.id.toLowerCase() === m.id.toLowerCase()).map((p) => p.user);
  const pos = users.length ? await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: users.map((user) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [m.id as Hex, user] as const })) }) : [];
  const rows = users.map((owner, i) => {
    if (pos[i]?.status !== "success") return null;
    const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
    if (!shares) return null;
    const debt = (Number(shares) * (Number(s[2]) + 1)) / (Number(s[3]) + 1e6) / scale;
    const collInLoan = (Number(coll) * Number(px)) / 1e36 / scale;
    return { owner, debtUsd: debt * lp, collUsd: collInLoan * lp, hf: debt > 0 ? (collInLoan * m.lltv) / debt : Infinity };
  }).filter((x): x is { owner: `0x${string}`; debtUsd: number; collUsd: number; hf: number } => !!x && x.debtUsd >= 1);
  const totalDebt = rows.reduce((a, x) => a + x.debtUsd, 0) || 1;
  const sorted = [...rows].sort((a, b) => b.debtUsd - a.debtUsd);
  const near = rows.filter((x) => x.hf < 1.1 && x.hf >= 1);
  const under = rows.filter((x) => x.collUsd < x.debtUsd);
  return {
    market: m, supplyUsd: supply * lp, borrowUsd: borrow * lp, utilization: u, feePct: Number(s[5]) / 1e18,
    rateNow: apy(morphoApr(u, r)), rateAt90: apy(morphoApr(0.9, r)), rateAt100: apy(morphoApr(1, r)),
    vaults: supplying.sort((a, b) => b.usd - a.usd),
    borrowers: idx ? rows.length : -1,
    top: sorted.slice(0, 8).map((x) => ({ owner: x.owner, debtUsd: x.debtUsd, share: x.debtUsd / totalDebt, hf: x.hf })),
    top5Share: sorted.slice(0, 5).reduce((a, x) => a + x.debtUsd, 0) / totalDebt,
    nearLiq: { count: near.length, debtUsd: near.reduce((a, x) => a + x.debtUsd, 0) },
    underwater: { count: under.length, shortfallUsd: under.reduce((a, x) => a + x.debtUsd - x.collUsd, 0) },
    liquidations: (idx?.liqs ?? []).filter((l) => l.protocol === "morpho" && l.market.toLowerCase() === m.id.toLowerCase()).slice(-10).reverse().map((l) => ({ block: l.block, tx: l.tx, borrower: l.borrower }))
  };
}

export function marketFlags(x: MarketXray, risk: RiskRow[]): Flag[] {
  const f: Flag[] = [];
  const coin = riskCoin(x.market.collateral.symbol);
  const row = coin ? risk.find((r) => r.coin === coin) : null;
  if (row && x.market.lltv > row.liqThreshold + 0.05) f.push({ level: "warn", text: `Liquidation at ${Math.round(x.market.lltv * 1000) / 10}% LTV is above Amphora's depth-based line for ${coin} (${Math.round(row.liqThreshold * 100)}%): large liquidations may not clear at fair prices.` });
  if (!row) f.push({ level: "info", text: `${x.market.collateral.symbol} has no Hyperliquid order book that Amphora scores, so liquidation depth is not checked here.` });
  if (x.utilization > 0.95) f.push({ level: "warn", text: `${Math.round(x.utilization * 100)}% of supply is borrowed: suppliers and the vaults above may have to wait to withdraw.` });
  if (x.top5Share > 0.8 && x.borrowers >= 5) f.push({ level: "info", text: `Five borrowers hold ${Math.round(x.top5Share * 100)}% of the debt: one large liquidation can move this market.` });
  if (x.nearLiq.count) f.push({ level: "warn", text: `${x.nearLiq.count} loan${x.nearLiq.count > 1 ? "s" : ""} (${Math.round(x.nearLiq.debtUsd).toLocaleString("en-US")} USD of debt) within 10% of liquidation.` });
  if (x.underwater.count) f.push({ level: "warn", text: `${x.underwater.count} loan${x.underwater.count > 1 ? "s are" : " is"} underwater: about $${Math.round(x.underwater.shortfallUsd).toLocaleString("en-US")} of bad debt.` });
  return f;
}
