import { AAVE_MARKETS, COLLATERAL_TOKENS, dataProviderAbi } from "./aave";
import { evm } from "./onchain";
import { loadLenderData, quotesFor, type BorrowKey, type CollateralKey } from "./rates";
import { readRates } from "./rateHistory";

/**
 * Backtest a loan: open it N days ago at a chosen LTV on each lender and replay the collateral's real price path
 * (Hyperliquid candles) with interest accruing at the lender's recorded rate (Amphora's own rate history where it
 * exists, today's rate before that). Reports the lowest health, when it happened, interest paid and whether the loan
 * would have been liquidated. Health = collateral value × liquidation threshold / debt.
 */
const COIN: Record<CollateralKey, string> = { HYPE: "HYPE", kHYPE: "HYPE", BTC: "BTC", ETH: "ETH", SOL: "SOL" };
const IDS: Record<string, string> = { "hyperlend-pooled": "hyperlend", "hypurrfi-pooled": "hypurrfi", "felix-cdp": "felix", "morpho-blue": "morpho", "euler-v2": "euler" };

export type BacktestLeg = { id: string; name: string; apyNow: number; liqLtv: number; minHealth: number; minAt: number; liquidatedAt: number | null; interestUsd: number; endHealth: number; rateSource: "history" | "today" };
export type Backtest = { collateral: CollateralKey; borrow: BorrowKey; days: number; ltv: number; amount: number; startPrice: number; endPrice: number; minPrice: number; maxDrawdown: number; legs: BacktestLeg[]; prices: [number, number][] };

async function candles(coin: string, days: number): Promise<[number, number][]> {
  const end = Date.now(), start = end - days * 86400_000;
  const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: days > 30 ? "4h" : "1h", startTime: start, endTime: end } }), cache: "no-store" });
  const j = (await r.json()) as { t: number; l: string; c: string }[];
  // The candle low is the price that matters for liquidation.
  return j.map((c) => [c.t, Number(c.l)] as [number, number]).filter((p) => p[1] > 0);
}

async function liqThreshold(id: string, collateral: CollateralKey, maxLtv: number) {
  const m = AAVE_MARKETS[id];
  if (!m) return maxLtv; // Morpho: LLTV is the line; Felix: 1/MCR is the line
  try {
    const cfg = await evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [COLLATERAL_TOKENS[collateral].address] });
    return Number(cfg[2]) / 1e4 || maxLtv;
  } catch { return maxLtv; }
}

export async function backtest(collateral: CollateralKey, borrow: BorrowKey, amount: number, ltv: number, days: number): Promise<Backtest> {
  const [rows, prices, store] = await Promise.all([loadLenderData(), candles(COIN[collateral], days), readRates().catch(() => ({}))]);
  if (prices.length < 10) throw new Error("No price history");
  const quotes = quotesFor(rows, collateral, borrow).filter((q) => q.open !== false);
  const start = prices[0][1], end = prices[prices.length - 1][1];
  const collUnits = amount; // collateral amount in units
  const debt0 = collUnits * start * ltv;
  let peak = 0, dd = 0, minP = Infinity;
  for (const [, p] of prices) { peak = Math.max(peak, p); dd = Math.max(dd, 1 - p / peak); minP = Math.min(minP, p); }

  const legs = await Promise.all(quotes.map(async (q): Promise<BacktestLeg | null> => {
    const id = IDS[q.lender.id] ?? q.lender.id;
    if (ltv > q.maxLtv) return null;
    const lt = await liqThreshold(id, collateral, q.maxLtv);
    const hist = ((store as Record<string, [number, number][]>)[`${borrow}:${q.lender.id}`] ?? []).slice().sort((a, b) => a[0] - b[0]);
    const rateAt = (t: number) => { let r = q.borrowApy; for (const [ts, v] of hist) { if (ts <= t) r = v; else break; } return r; };
    let debt = debt0, minH = Infinity, minAt = prices[0][0], liq: number | null = null;
    for (let i = 0; i < prices.length; i++) {
      const [t, p] = prices[i];
      if (i > 0) { const dt = (t - prices[i - 1][0]) / (365 * 86400_000); debt *= Math.exp(Math.log(1 + rateAt(t) / 100) * dt); }
      const h = (collUnits * p * lt) / debt;
      if (h < minH) { minH = h; minAt = t; }
      if (h < 1 && liq == null) liq = t;
    }
    return { id, name: q.lender.name, apyNow: q.borrowApy, liqLtv: lt, minHealth: minH, minAt, liquidatedAt: liq, interestUsd: debt - debt0, endHealth: (collUnits * end * lt) / debt, rateSource: hist.length > 3 ? "history" : "today" };
  }));
  // Thin the chart to ≤ 240 points.
  const stepN = Math.max(1, Math.ceil(prices.length / 240));
  return { collateral, borrow, days, ltv, amount, startPrice: start, endPrice: end, minPrice: minP, maxDrawdown: dd, legs: legs.filter((x): x is BacktestLeg => !!x).sort((a, b) => b.minHealth - a.minHealth), prices: prices.filter((_, i) => i % stepN === 0) };
}
