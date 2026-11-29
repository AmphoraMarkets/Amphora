import { parseAbi, type Address } from "viem";
import { AAVE_MARKETS, priceOf } from "./aave";
import { evm, felixTroves, lenderPositions } from "./onchain";
import { morphoPositions, vaultPositions } from "./morphoApi";

/** One interest-bearing line in a wallet: something it earns on, or a loan it pays for. */
export type NetLine = { source: string; side: "earn" | "borrow"; asset: string; amount: number; usd: number; apy: number; yearlyUsd: number };
export type NetSummary = { lines: NetLine[]; earnYearUsd: number; costYearUsd: number; netYearUsd: number; netMonthUsd: number; netWorthUsd: number; updatedAt: number };

const dpRates = parseAbi([
  "function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)"
]);
const SECS = 365 * 24 * 3600;
/** Aave rates are per-year APRs in ray, compounded per second. */
const rayToApy = (r: bigint) => (Math.pow(1 + Number(r) / 1e27 / SECS, SECS) - 1) * 100;

async function mids(): Promise<Record<string, number>> {
  try {
    const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" });
    return Object.fromEntries(Object.entries((await r.json()) as Record<string, string>).map(([k, v]) => [k, Number(v)]));
  } catch { return {}; }
}

export async function netSummary(user: Address): Promise<NetSummary> {
  const [aave, felix, morpho, vaults, px] = await Promise.all([
    lenderPositions(user).catch(() => []), felixTroves(user).catch(() => []),
    morphoPositions(user).catch(() => []), vaultPositions(user).catch(() => []), mids()
  ]);
  const lines: NetLine[] = [];
  await Promise.all(aave.map(async (p) => {
    const m = AAVE_MARKETS[p.id];
    const rate = (a: Address) => evm.readContract({ address: m.dataProvider, abi: dpRates, functionName: "getReserveData", args: [a] }).catch(() => null);
    for (const s of p.supplied) {
      const r = await rate(s.address);
      const usd = s.amount * priceOf(s.symbol, px), apy = r ? rayToApy(r[5]) : 0;
      lines.push({ source: p.name, side: "earn", asset: s.symbol, amount: s.amount, usd, apy, yearlyUsd: (usd * apy) / 100 });
    }
    for (const b of p.borrowed) {
      const r = await rate(b.address);
      const usd = b.amount * priceOf(b.symbol, px), apy = r ? rayToApy(r[6]) : 0;
      lines.push({ source: p.name, side: "borrow", asset: b.symbol, amount: b.amount, usd, apy, yearlyUsd: (usd * apy) / 100 });
    }
  }));
  for (const t of felix) lines.push({ source: `Felix ${t.branch} trove`, side: "borrow", asset: "feUSD", amount: t.debt, usd: t.debt, apy: t.rate * 100, yearlyUsd: t.debt * t.rate });
  for (const l of morpho) if (l.debt > 0) lines.push({ source: `Morpho ${l.market.collateral.symbol}/${l.market.loan.symbol}`, side: "borrow", asset: l.market.loan.symbol, amount: l.debt, usd: l.debtUsd, apy: l.market.borrowApy, yearlyUsd: (l.debtUsd * l.market.borrowApy) / 100 });
  for (const v of vaults) lines.push({ source: v.vault.name, side: "earn", asset: v.vault.asset.symbol, amount: v.assets, usd: v.usd, apy: v.vault.apy, yearlyUsd: (v.usd * v.vault.apy) / 100 });
  const earn = lines.filter((l) => l.side === "earn").reduce((a, l) => a + l.yearlyUsd, 0);
  const cost = lines.filter((l) => l.side === "borrow").reduce((a, l) => a + l.yearlyUsd, 0);
  lines.sort((a, b) => Number(a.side === "borrow") - Number(b.side === "borrow") || b.usd - a.usd);
  // Net worth in lending: everything supplied or held as collateral and in vaults, minus all debt.
  const netWorthUsd = aave.reduce((a, p) => a + p.collateralUsd + p.supplied.filter((x) => !x.collateral).reduce((b, x) => b + x.amount * priceOf(x.symbol, px), 0) - p.debtUsd, 0)
    + felix.reduce((a, t) => a + t.collUsd - t.debt, 0) + morpho.reduce((a, l) => a + l.collateralUsd - l.debtUsd, 0) + vaults.reduce((a, v) => a + v.usd, 0);
  return { lines, earnYearUsd: earn, costYearUsd: cost, netYearUsd: earn - cost, netMonthUsd: (earn - cost) / 12, netWorthUsd, updatedAt: Date.now() };
}
