/**
 * Live lender rates for the Hyperliquid stack, from the public DefiLlama yields API.
 * Lenders live on HyperEVM today; Amphora routes the user to the cheapest one.
 */
import type { MorphoMarket } from "./morpho";

type Pool = { pool: string; chain: string; project: string; symbol: string; tvlUsd: number; apyBase: number | null };
type LendBorrow = { pool: string; apyBaseBorrow: number | null; ltv: number | null; borrowable: boolean | null; mintedCoin?: string | null; totalBorrowUsd: number | null; totalSupplyUsd: number | null };

export type Lender = { id: string; name: string; logo: string; url: string; kind: "variable" | "cdp" | "isolated" | "vault" };
export const LENDERS: Record<string, Lender> = {
  "hyperlend-pooled": { id: "hyperlend", name: "HyperLend", logo: "/logos/hyperlend.webp", url: "https://app.hyperlend.finance", kind: "variable" },
  "hypurrfi-pooled": { id: "hypurrfi", name: "HypurrFi", logo: "/logos/hypurrfi.webp", url: "https://app.hypurr.fi", kind: "variable" },
  "felix-cdp": { id: "felix", name: "Felix", logo: "/logos/felix.webp", url: "https://www.usefelix.xyz", kind: "cdp" },
  "morpho-blue": { id: "morpho", name: "Morpho", logo: "/logos/morpho.webp", url: "https://app.morpho.org/hyperevm/borrow", kind: "isolated" },
  "euler-v2": { id: "euler", name: "Euler", logo: "/logos/euler.webp", url: "https://app.euler.finance/?network=hyperevm", kind: "vault" }
};

/** Smallest free liquidity a Morpho market needs before we quote it, so tiny markets with odd rates don't win. */
const MIN_ISOLATED_LIQ = 50_000;

export const COLLATERALS = { HYPE: "WHYPE", kHYPE: "KHYPE", BTC: "UBTC", ETH: "UETH", SOL: "USOL" } as const;
export const BORROWS = { USDC: "USDC", USDT0: "USD₮0", feUSD: "FEUSD" } as const;
export type CollateralKey = keyof typeof COLLATERALS;
export type BorrowKey = keyof typeof BORROWS;

export type Quote = {
  lender: Lender;
  borrowApy: number;
  maxLtv: number;
  liquidityUsd: number;
  borrowSymbol: string;
  /** false when the lender has frozen or paused this market on-chain. */
  open?: boolean;
  status?: string;
  /** Extra context shown with the quote (e.g. Morpho's LTV is the liquidation line). */
  note?: string;
  /** The exact Morpho market, so the borrow can be executed directly. */
  market?: MorphoMarket;
  /** true when Amphora can execute this borrow directly from the user's wallet. */
  direct?: boolean;
};

async function getFresh<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json() as Promise<T>;
}

type Joined = Pool & { lb: LendBorrow | undefined };
let memo: { at: number; rows: Joined[] } | null = null;
let kinetiq: { apy: number; tvlUsd: number } | null = null;
let morphoVaultApy = new Map<string, number>();
/** DefiLlama supply APY for a Morpho vault share symbol (upper case), after loadLenderData has run. */
export function llamaVaultApy(symbol: string) { return morphoVaultApy.get(symbol.toUpperCase()); }
/** Kinetiq kHYPE staking APY (percent) and TVL, refreshed with the lender data. */
export async function kinetiqStats() { await loadLenderData(); return kinetiq; }
let inflight: Promise<Joined[]> | null = null;
const TTL = 5 * 60_000;

/** DefiLlama's full pool list is ~15 MB, too big for the fetch cache, so we keep only the rows we need in memory. */
export async function loadLenderData(): Promise<Joined[]> {
  if (memo && Date.now() - memo.at < TTL) return memo.rows;
  if (!inflight) {
    inflight = (async () => {
      const [pools, lb] = await Promise.all([
        getFresh<{ data: Pool[] }>("https://yields.llama.fi/pools"),
        getFresh<LendBorrow[]>("https://yields.llama.fi/lendBorrow")
      ]);
      const lbById = new Map(lb.map((x) => [x.pool, x]));
      const k = pools.data.find((p) => p.project === "kinetiq-khype" && p.symbol === "KHYPE");
      if (k) kinetiq = { apy: k.apyBase ?? 0, tvlUsd: k.tvlUsd };
      // Morpho vault share tokens (FEUSDCV2…) have no lend/borrow row; keep their supply APY by symbol.
      morphoVaultApy = new Map(pools.data.filter((p) => p.chain === "Hyperliquid L1" && p.project === "morpho-blue" && p.apyBase != null && p.tvlUsd > 50_000).map((p) => [p.symbol, p.apyBase as number]));
      const rows = pools.data
        .filter((p) => p.chain === "Hyperliquid L1" && p.project in LENDERS)
        .map((p) => ({ ...p, lb: lbById.get(p.pool) }))
        .filter((p) => p.lb);
      memo = { at: Date.now(), rows };
      return rows;
    })().finally(() => { inflight = null; });
  }
  try {
    return await inflight;
  } catch (e) {
    if (memo) return memo.rows;
    throw e;
  }
}

type Row = Awaited<ReturnType<typeof loadLenderData>>[number];

function biggest(rows: Row[], project: string, symbol: string) {
  return rows
    .filter((r) => r.project === project && r.symbol === symbol)
    .sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))[0];
}

export function quotesFor(rows: Row[], collateral: CollateralKey, borrow: BorrowKey): Quote[] {
  const colSym = COLLATERALS[collateral];
  const borSym = BORROWS[borrow];
  const out: Quote[] = [];
  for (const project of Object.keys(LENDERS)) {
    const lender = LENDERS[project];
    if (lender.kind === "isolated") {
      // Morpho Blue: one row per market; symbol is the collateral, mintedCoin the loan asset, ltv the LLTV.
      const best = rows
        .filter((r) => r.project === project && r.symbol === colSym && r.lb?.mintedCoin === borSym && r.lb.borrowable !== false && r.lb.apyBaseBorrow != null && r.lb.ltv)
        .map((r) => ({ r, liq: Math.max(0, (r.lb!.totalSupplyUsd ?? 0) - (r.lb!.totalBorrowUsd ?? 0)) }))
        .filter((x) => x.liq >= MIN_ISOLATED_LIQ)
        .sort((a, b) => (a.r.lb!.apyBaseBorrow as number) - (b.r.lb!.apyBaseBorrow as number))[0];
      if (best) out.push({ lender, borrowApy: best.r.lb!.apyBaseBorrow as number, maxLtv: best.r.lb!.ltv as number, liquidityUsd: best.liq, borrowSymbol: borrow, note: `isolated market · liquidation at ${Math.round((best.r.lb!.ltv as number) * 100)}% LTV` });
      continue;
    }
    if (lender.kind === "vault") {
      // Euler v2: DefiLlama has the borrow vault's rate but not per-collateral LTVs, so quote only when an LTV is published.
      const bor = rows.filter((r) => r.project === project && r.symbol === borSym && r.lb?.apyBaseBorrow != null).sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))[0];
      const col = biggest(rows, project, colSym);
      const ltv = col?.lb?.ltv || bor?.lb?.ltv;
      if (!bor?.lb || !ltv) continue;
      out.push({ lender, borrowApy: bor.lb.apyBaseBorrow as number, maxLtv: ltv, liquidityUsd: Math.max(0, (bor.lb.totalSupplyUsd ?? 0) - (bor.lb.totalBorrowUsd ?? 0)), borrowSymbol: borrow, note: "Euler vault" });
      continue;
    }
    const col = biggest(rows, project, colSym);
    if (!col?.lb?.ltv) continue;
    if (lender.kind === "cdp") {
      if (borrow !== "feUSD" || col.lb.apyBaseBorrow == null) continue;
      out.push({ lender, borrowApy: col.lb.apyBaseBorrow, maxLtv: col.lb.ltv, liquidityUsd: col.tvlUsd, borrowSymbol: "feUSD" });
    } else {
      const bor = biggest(rows, project, borSym);
      if (!bor?.lb || bor.lb.apyBaseBorrow == null || bor.lb.borrowable === false) continue;
      const liq = Math.max(0, (bor.lb.totalSupplyUsd ?? 0) - (bor.lb.totalBorrowUsd ?? 0));
      out.push({ lender, borrowApy: bor.lb.apyBaseBorrow, maxLtv: col.lb.ltv, liquidityUsd: liq, borrowSymbol: borrow });
    }
  }
  return out.sort((a, b) => a.borrowApy - b.borrowApy);
}

/** Best supply APYs (for the market pulse). */
export function supplyApys(rows: Row[]) {
  return rows
    .filter((r) => r.apyBase != null && r.tvlUsd > 500_000 && LENDERS[r.project].kind !== "isolated")
    .map((r) => ({ lender: LENDERS[r.project], symbol: r.symbol, apy: r.apyBase as number, tvlUsd: r.tvlUsd }))
    .sort((a, b) => b.apy - a.apy);
}
