import type { L2Book } from "./hl";

/**
 * Amphora risk engine v1.
 *
 * Safe LTV comes from how much sell-side liquidity the market can absorb, not from an oracle price alone.
 * We measure bid depth (USD) within 0.5%, 1%, 2% and 5% of mid on the HyperCore order book, then map
 * depth at 2% onto a loan-to-value curve. Thin books get small limits or none at all.
 */
export const BANDS = [0.005, 0.01, 0.02, 0.05] as const;

export type Depth = { band: number; bidUsd: number; askUsd: number };

/**
 * Depth per band. Pass books from finest to coarsest: each band uses the finest book whose
 * 20 visible levels reach past that band, so wide bands are not under-counted.
 */
export function depthFromBook(book: L2Book | L2Book[]) {
  const books = Array.isArray(book) ? book : [book];
  const [bids0, asks0] = books[0].levels;
  const bestBid = bids0.length ? Number(bids0[0].px) : 0;
  const bestAsk = asks0.length ? Number(asks0[0].px) : 0;
  const mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : bestBid || bestAsk;
  const sum = (lv: L2Book["levels"][0], pred: (px: number) => boolean) => lv.filter((l) => pred(Number(l.px))).reduce((s, l) => s + Number(l.px) * Number(l.sz), 0);
  const depth: Depth[] = BANDS.map((band) => {
    const lo = mid * (1 - band);
    const hi = mid * (1 + band);
    const bidBook = books.find((b) => { const lv = b.levels[0]; return lv.length && Number(lv[lv.length - 1].px) < lo; }) ?? books[books.length - 1];
    const askBook = books.find((b) => { const lv = b.levels[1]; return lv.length && Number(lv[lv.length - 1].px) > hi; }) ?? books[books.length - 1];
    return { band, bidUsd: sum(bidBook.levels[0], (px) => px >= lo), askUsd: sum(askBook.levels[1], (px) => px <= hi) };
  });
  return { mid, spreadBps: mid ? ((bestAsk - bestBid) / mid) * 1e4 : 0, depth };
}

export const MIN_DEPTH_USD = 20_000;
export const MAX_LTV = 0.7;
export const LIQ_BUFFER = 0.08;

/** Depth at -2% (USD) -> safe LTV. $50k ≈ 30%, $1M ≈ 46%, $10M ≈ 58%, $100M ≈ 70% (cap). */
export function safeLtv(depth2pctUsd: number) {
  if (depth2pctUsd < MIN_DEPTH_USD) return 0;
  const ltv = 0.3 + 0.12 * Math.log10(depth2pctUsd / 50_000);
  return Math.max(0, Math.min(MAX_LTV, ltv));
}

export type Tier = "Deep" | "Moderate" | "Thin" | "Too thin";
export function tier(ltv: number): Tier {
  if (ltv >= 0.55) return "Deep";
  if (ltv >= 0.42) return "Moderate";
  if (ltv > 0) return "Thin";
  return "Too thin";
}

export type RiskRow = {
  coin: string;
  mid: number;
  spreadBps: number;
  depth: Depth[];
  safeLtv: number;
  liqThreshold: number;
  tier: Tier;
  fundingApr: number;
  dayVolumeUsd: number;
  change24h: number;
};
