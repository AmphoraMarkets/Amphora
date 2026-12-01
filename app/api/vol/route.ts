import { realizedVol } from "@/lib/liqOdds";

export const revalidate = 3600;
const OK = new Set(["HYPE", "BTC", "ETH"]);

/** Realized daily volatility (last 60 days) for HYPE, BTC and ETH, used for liquidation odds. */
export async function GET() {
  const out = await Promise.all([...OK].map((c) => realizedVol(c).catch(() => null)));
  return Response.json({ vols: out.filter(Boolean), method: "Daily log returns, last 60 days of Hyperliquid candles" }, { headers: { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
