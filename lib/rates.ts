/**
 * Live lender rates for the Hyperliquid stack, from the public DefiLlama yields API.
 * Lenders live on HyperEVM today; Amphora routes the user to the cheapest one.
 */
type Pool = { pool: string; chain: string; project: string; symbol: string; tvlUsd: number; apyBase: number | null };
type LendBorrow = { pool: string; apyBaseBorrow: number | null; ltv: number | null; borrowable: boolean | null; totalBorrowUsd: number | null; totalSupplyUsd: number | null };

export type Lender = { id: string; name: string; logo: string; url: string; kind: "variable" | "cdp" };
export const LENDERS: Record<string, Lender> = {
  "hyperlend-pooled": { id: "hyperlend", name: "HyperLend", logo: "/logos/hyperlend.webp", url: "https://app.hyperlend.finance", kind: "variable" },
  "hypurrfi-pooled": { id: "hypurrfi", name: "HypurrFi", logo: "/logos/hypurrfi.webp", url: "https://app.hypurr.fi", kind: "variable" },
  "felix-cdp": { id: "felix", name: "Felix", logo: "/logos/felix.webp", url: "https://www.usefelix.xyz", kind: "cdp" }
};

export const COLLATERALS = { HYPE: "WHYPE", kHYPE: "KHYPE", BTC: "UBTC", ETH: "UETH" } as const;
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
    .filter((r) => r.apyBase != null && r.tvlUsd > 500_000)
    .map((r) => ({ lender: LENDERS[r.project], symbol: r.symbol, apy: r.apyBase as number, tvlUsd: r.tvlUsd }))
    .sort((a, b) => b.apy - a.apy);
}
