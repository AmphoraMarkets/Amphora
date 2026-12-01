/**
 * Rough chance that a loan is liquidated within a horizon, from the collateral's realized volatility.
 * Model: log price as a driftless random walk with the last 60 days' daily volatility; the chance of touching the
 * liquidation price before the horizon follows the reflection principle, P = 2·Φ(ln(L/P0) / (σ·√t)).
 * Real prices have fatter tails and jumps, so this reads as a floor, never a promise.
 */
export type Vol = { coin: string; dailyVol: number; days: number; updatedAt: number };

const erf = (x: number) => {
  // Abramowitz–Stegun 7.1.26, |error| < 1.5e-7.
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
};
export const normCdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));

/** Chance of touching `liqPx` from `px` within `days`, given daily volatility. 0 when not at risk, 1 when already past. */
export function liqChance(px: number, liqPx: number, dailyVol: number, days: number): number {
  if (!(px > 0) || !(liqPx > 0) || !(dailyVol > 0)) return 0;
  if (liqPx >= px) return 1;
  const z = Math.log(liqPx / px) / (dailyVol * Math.sqrt(days));
  return Math.min(1, 2 * normCdf(z));
}

/** Plain words for a chance: "under 1 in 1,000", "about 3%", "about 1 in 3". */
export function chanceWords(p: number): string {
  if (p >= 0.995) return "almost certain";
  if (p < 0.001) return "under 0.1%";
  if (p < 0.01) return `about ${(p * 100).toFixed(1)}%`;
  return `about ${Math.round(p * 100)}%`;
}

/** Daily log-return volatility over the last `days` daily candles on Hyperliquid. */
export async function realizedVol(coin: string, days = 60): Promise<Vol> {
  const end = Date.now(), start = end - (days + 2) * 86400e3;
  const r = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1d", startTime: start, endTime: end } }),
    next: { revalidate: 3600 }
  });
  if (!r.ok) throw new Error(`candles ${r.status}`);
  const c = (await r.json()) as { c: string }[];
  const closes = c.map((x) => Number(x.c)).filter((x) => x > 0);
  if (closes.length < 15) throw new Error("not enough candles");
  const rets = closes.slice(1).map((x, i) => Math.log(x / closes[i]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const v = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return { coin, dailyVol: Math.sqrt(v), days: rets.length, updatedAt: end };
}
