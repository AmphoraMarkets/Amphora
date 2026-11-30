import { parseAbi, type Hex } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, dataProviderAbi } from "./aave";
import { MORPHO, morphoAbi, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { aaveApr, aaveCurve, morphoApr } from "./rateImpact";
import type { BorrowKey, CollateralKey } from "./rates";

/**
 * Split one borrow across lenders so the blended rate is as low as possible. Every lender's variable rate rises as
 * it lends more (its own rate curve), so a large borrow is cheapest when spread out. Water-filling in small slices:
 * each slice goes to the lender whose rate after taking it is lowest, within that lender's free liquidity and only if
 * the borrower's LTV fits under that lender's limit. Collateral is split in the same proportion, so every leg runs at
 * the same LTV.
 */
const irmAbi = parseAbi(["function rateAtTarget(bytes32 id) view returns (int256)"]);
const YEAR = 365 * 24 * 3600;
const apy = (apr: number) => (Math.exp(apr) - 1) * 100;

type Lender = { id: string; name: string; kind: "aave" | "morpho"; market?: MorphoMarket; supply: number; debt: number; free: number; maxLtv: number; rate: (debt: number, supply: number) => number };
export type Leg = { id: string; name: string; kind: "aave" | "morpho"; marketId?: Hex; params?: MorphoMarket["params"]; lltv?: number; share: number; amount: number; apyAfter: number; apyNow: number };
export type SplitPlan = { collateral: CollateralKey; borrow: BorrowKey; amount: number; ltv: number; legs: Leg[]; blendedApy: number; bestSingle: { id: string; name: string; apy: number } | null; savingBps: number };

async function lenders(c: CollateralKey, b: BorrowKey): Promise<Lender[]> {
  const col = COLLATERAL_TOKENS[c], bor = BORROW_TOKENS[b];
  if (!col || !bor) return [];
  const scale = 10 ** bor.decimals;
  const out: Lender[] = [];
  await Promise.all(Object.entries(AAVE_MARKETS).map(async ([id, m]) => {
    try {
      const [cv, cfg] = await Promise.all([aaveCurve(id, bor.address), evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [col.address] })]);
      if (!cfg[5] || cfg[1] === 0n) return;
      const supply = cv.supply / scale, debt = cv.debt / scale;
      out.push({ id, name: m.name, kind: "aave", supply, debt, free: supply - debt, maxLtv: Number(cfg[1]) / 1e4 - 0.02, rate: (d, s) => apy(aaveApr(Math.min(1, d / s), cv.k)) });
    } catch { /* reserve not listed */ }
  }));
  const mm = (await morphoMarkets().catch(() => [])).filter((x) => x.collateral.address.toLowerCase() === col.address.toLowerCase() && x.loan.address.toLowerCase() === bor.address.toLowerCase() && x.liquidityUsd >= 20_000).sort((x, y) => y.liquidityUsd - x.liquidityUsd).slice(0, 3);
  await Promise.all(mm.map(async (m) => {
    try {
      const [st, rat] = await Promise.all([
        evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [m.id as Hex] }),
        evm.readContract({ address: m.params.irm, abi: irmAbi, functionName: "rateAtTarget", args: [m.id as Hex] })
      ]);
      const supply = Number(st[0]) / scale, debt = Number(st[2]) / scale, r = Number(rat) / 1e18;
      out.push({ id: `morpho:${m.id}`, name: `Morpho ${m.collateral.symbol}/${m.loan.symbol} ${Math.round(m.lltv * 100)}%`, kind: "morpho", market: m, supply, debt, free: supply - debt, maxLtv: m.lltv - 0.05, rate: (d, s) => apy(morphoApr(Math.min(1, d / s), r)) });
    } catch { /* skip */ }
  }));
  return out;
}

export async function splitBorrow(c: CollateralKey, b: BorrowKey, amount: number, ltv: number): Promise<SplitPlan> {
  const ls = (await lenders(c, b)).filter((l) => ltv <= l.maxLtv && l.free > 0);
  const slices = 40, step = amount / slices;
  const took = new Map<string, number>(ls.map((l) => [l.id, 0]));
  const after = (l: Lender, extra: number) => l.rate(l.debt + extra, l.supply);
  let placed = 0;
  for (let i = 0; i < slices; i++) {
    let best: Lender | null = null, bestRate = Infinity;
    for (const l of ls) {
      const t = took.get(l.id)! + step;
      if (t > l.free * 0.9) continue; // keep 10% of a lender's free liquidity untouched
      const r = after(l, t);
      if (r < bestRate) { bestRate = r; best = l; }
    }
    if (!best) break;
    took.set(best.id, took.get(best.id)! + step);
    placed += step;
  }
  const legs: Leg[] = ls.filter((l) => took.get(l.id)! > 0).map((l) => {
    const a = took.get(l.id)!;
    return { id: l.id, name: l.name, kind: l.kind, marketId: l.market?.id as Hex | undefined, params: l.market?.params, lltv: l.market?.lltv, amount: a, share: a / Math.max(placed, 1e-9), apyAfter: after(l, a), apyNow: l.rate(l.debt, l.supply) };
  }).sort((x, y) => y.amount - x.amount);
  // A borrow pays each leg's post-borrow rate on that leg's debt.
  const blendedApy = legs.reduce((a, l) => a + l.apyAfter * l.amount, 0) / Math.max(placed, 1e-9);
  const singles = ls.filter((l) => amount <= l.free * 0.9).map((l) => ({ id: l.id, name: l.name, apy: after(l, amount) })).sort((x, y) => x.apy - y.apy);
  const bestSingle = singles[0] ?? null;
  return { collateral: c, borrow: b, amount: placed, ltv, legs, blendedApy, bestSingle, savingBps: bestSingle && placed >= amount * 0.999 ? Math.round((bestSingle.apy - blendedApy) * 100) : 0 };
}
