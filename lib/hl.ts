/** Minimal read-only client for the public Hyperliquid info API (HyperCore). */
const INFO = "https://api.hyperliquid.xyz/info";

async function info<T>(body: unknown, revalidate = 10): Promise<T> {
  const res = await fetch(INFO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    next: { revalidate }
  });
  if (!res.ok) throw new Error(`Hyperliquid info ${res.status}`);
  return res.json() as Promise<T>;
}

export type Level = { px: string; sz: string; n: number };
export type L2Book = { coin: string; time: number; levels: [Level[], Level[]] };

export function l2Book(coin: string, nSigFigs?: 2 | 3 | 4 | 5) {
  return info<L2Book>(nSigFigs ? { type: "l2Book", coin, nSigFigs } : { type: "l2Book", coin }, 5);
}

/**
 * The info API returns at most 20 levels per side, which can be narrower than 2–5% from mid.
 * Fetch the full-precision book plus coarser aggregated books so every depth band is covered.
 */
export async function l2Books(coin: string) {
  const [fine, mid, coarse] = await Promise.all([
    l2Book(coin),
    l2Book(coin, 3).catch(() => null),
    l2Book(coin, 2).catch(() => null)
  ]);
  return [fine, mid, coarse].filter((b): b is L2Book => !!b);
}

export type AssetCtx = {
  funding: string;
  openInterest: string;
  dayNtlVlm: string;
  markPx: string;
  midPx: string | null;
  oraclePx: string;
  prevDayPx: string;
};
type Meta = { universe: { name: string; szDecimals: number; maxLeverage: number; isDelisted?: boolean }[] };

export async function perpMarkets() {
  const [meta, ctxs] = await info<[Meta, AssetCtx[]]>({ type: "metaAndAssetCtxs" }, 15);
  return meta.universe
    .map((u, i) => ({ ...u, ctx: ctxs[i] }))
    .filter((m) => !m.isDelisted && m.ctx);
}

export type ClearinghouseState = {
  marginSummary: { accountValue: string; totalNtlPos: string; totalMarginUsed?: string };
  assetPositions: { position: { coin: string; szi: string; entryPx: string; positionValue: string; unrealizedPnl: string; liquidationPx: string | null; leverage?: { type: string; value: number }; cumFunding?: { sinceOpen: string } } }[];
};

export function clearinghouseState(user: string) {
  return info<ClearinghouseState>({ type: "clearinghouseState", user }, 5);
}

export function fundingHistory(coin: string, startTime: number) {
  return info<{ coin: string; fundingRate: string; time: number }[]>({ type: "fundingHistory", coin, startTime }, 300);
}
