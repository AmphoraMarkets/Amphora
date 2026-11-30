import { get, put } from "@vercel/blob";
import { parseAbi, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS } from "./aave";
import { LEND_ASSETS, type LendAsset } from "./lend";
import { readRates } from "./rateHistory";

/**
 * Realized vs advertised yield. "Realized" is what a deposit actually earned, from the growth of the vault's share
 * price (Morpho, from Morpho's API) or the pool's supply index (HyperLend / HypurrFi, snapshotted daily by Amphora
 * because the public RPC serves no history). "Advertised" is the average APY shown over the same window.
 */
export const WINDOWS = [7, 30, 90] as const;
export type YieldWindow = { days: number; realized: number | null; advertised: number | null };
export type YieldRow = { key: string; kind: "vault" | "pool"; name: string; asset: string; tvlUsd: number; nowApy: number; windows: YieldWindow[]; since?: string; flag: "short" | "ok" | null; href: string };

const API = "https://blue-api.morpho.org/graphql";
const DAY = 86_400;
const ann = (growth: number, days: number) => (Math.pow(growth, 365 / days) - 1) * 100;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
/** Short of the advertised rate by more than a point and a fifth: the shown number oversells. */
function flagOf(w: YieldWindow | undefined): YieldRow["flag"] {
  if (!w || w.realized == null || w.advertised == null) return null;
  return w.realized < w.advertised - Math.max(1, w.advertised * 0.2) ? "short" : "ok";
}

type Pt = { x: number; y: number | string | null };
async function vaultRows(): Promise<YieldRow[]> {
  const start = Math.floor(Date.now() / 1000) - 92 * DAY;
  type V = { address: string; name: string; asset: { symbol: string }; state: { netApy: number | null; totalAssetsUsd: number | null } | null; historicalState: { totalAssets: Pt[]; totalSupply: Pt[]; netApy: Pt[] } };
  // Morpho caps query complexity, so the 90-day history is fetched 15 vaults at a time.
  const page = async (skip: number) => {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ query: `{ vaults(first: 15, skip: ${skip}, where: { chainId_in: [999], totalAssetsUsd_gte: 100000 }, orderBy: TotalAssetsUsd, orderDirection: Desc) { items { address name asset { symbol } state { netApy totalAssetsUsd } historicalState { totalAssets(options: { startTimestamp: ${start}, interval: DAY }) { x y } totalSupply(options: { startTimestamp: ${start}, interval: DAY }) { x y } netApy(options: { startTimestamp: ${start}, interval: DAY }) { x y } } } } }` }) });
    const j = (await r.json()) as { data?: { vaults: { items: V[] } } };
    return j.data?.vaults.items ?? [];
  };
  const items = (await Promise.all([0, 15, 30].map((s) => page(s).catch(() => [] as V[])))).flat();
  return items.map((v) => {
    const sup = new Map(v.historicalState.totalSupply.map((p) => [p.x, Number(p.y)]));
    const sp = v.historicalState.totalAssets.map((p) => ({ x: p.x, y: Number(p.y) / (sup.get(p.x) || NaN) })).filter((p) => Number.isFinite(p.y) && p.y > 0).sort((a, b) => a.x - b.x);
    const apys = v.historicalState.netApy.filter((p) => typeof p.y === "number").map((p) => ({ x: p.x, y: (p.y as number) * 100 }));
    const last = sp.at(-1);
    const windows = WINDOWS.map((days): YieldWindow => {
      if (!last) return { days, realized: null, advertised: null };
      const from = sp.find((p) => p.x >= last.x - days * DAY - DAY / 2);
      const span = from ? (last.x - from.x) / DAY : 0;
      return { days, realized: from && span >= days * 0.8 ? ann(last.y / from.y, span) : null, advertised: avg(apys.filter((p) => p.x >= last.x - days * DAY).map((p) => p.y)) };
    });
    return { key: `vault:${v.address.toLowerCase()}`, kind: "vault" as const, name: v.name, asset: v.asset.symbol, tvlUsd: v.state?.totalAssetsUsd ?? 0, nowApy: (v.state?.netApy ?? 0) * 100, windows, flag: flagOf(windows[1]), href: `/vaults/${v.address}` };
  });
}

// ---- HyperLend / HypurrFi supply index, snapshotted daily ------------------------------------------------------
const SNAP = "yield/aave-index-v1.json";
type Snap = { d: string; t: number; idx: Record<string, string> };
const dpAbi = parseAbi(["function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)"]);
const POOLS = ["hyperlend", "hypurrfi"] as const;

async function readSnaps(): Promise<Snap[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(SNAP, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Snap[]) : []; } catch { return []; }
}

async function readIndexes() {
  const calls = POOLS.flatMap((p) => (Object.keys(LEND_ASSETS) as LendAsset[]).map((a) => ({ p, a, address: AAVE_MARKETS[p].dataProvider, token: LEND_ASSETS[a].address as Address })));
  const r = await evm.multicall({ allowFailure: true, contracts: calls.map((c) => ({ address: c.address, abi: dpAbi, functionName: "getReserveData" as const, args: [c.token] as const })) });
  const out: Record<string, { index: bigint; supplyRaw: bigint; apy: number }> = {};
  calls.forEach((c, i) => {
    if (r[i].status !== "success") return;
    const d = r[i].result as readonly bigint[];
    if (d[2] === 0n) return;
    out[`${c.p}:${c.a}`] = { index: d[9], supplyRaw: d[2], apy: (Math.exp(Number(d[5]) / 1e27) - 1) * 100 };
  });
  return out;
}

/** Once a day (from the 30-minute schedule): store each pool's supply index. */
export async function recordYieldIndex() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const d = new Date().toISOString().slice(0, 10);
  const h = await readSnaps();
  if (h.at(-1)?.d === d) return null;
  const now = await readIndexes();
  const snap: Snap = { d, t: Math.floor(Date.now() / 1000), idx: Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.index.toString()])) };
  await put(SNAP, JSON.stringify([...h, snap].slice(-120)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { d, pools: Object.keys(snap.idx).length };
}

async function poolRows(): Promise<YieldRow[]> {
  const [snaps, now, rates, mids] = await Promise.all([readSnaps(), readIndexes(), readRates().catch(() => ({}) as Record<string, unknown>),
    fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" }).then((r) => r.json() as Promise<Record<string, string>>).catch(() => ({}) as Record<string, string>)]);
  const px = (a: LendAsset) => (a === "USDC" || a === "USDT0" ? 1 : Number(mids[a === "kHYPE" ? "HYPE" : a] ?? 0));
  const t = Math.floor(Date.now() / 1000);
  return Object.entries(now).map(([k, v]) => {
    const [pool, asset] = k.split(":") as [(typeof POOLS)[number], LendAsset];
    const series = ((rates as Record<string, [number, number][]>)[`supply:${asset}:${pool}`] ?? []);
    const first = snaps.find((s) => s.idx[k]);
    const windows = WINDOWS.map((days): YieldWindow => {
      const from = snaps.find((s) => s.idx[k] && s.t >= t - days * DAY - DAY / 2);
      const span = from ? (t - from.t) / DAY : 0;
      const realized = from && span >= days * 0.8 ? ann(Number(v.index) / Number(from.idx[k]), span) : null;
      return { days, realized, advertised: avg(series.filter((p) => p[0] >= (t - days * DAY) * 1000).map((p) => p[1])) };
    });
    const dec = LEND_ASSETS[asset].decimals;
    return { key: `pool:${k}`, kind: "pool" as const, name: AAVE_MARKETS[pool].name, asset, tvlUsd: (Number(v.supplyRaw) / 10 ** dec) * px(asset), nowApy: v.apy, windows, since: first?.d, flag: flagOf(windows[1]), href: `/lenders/${pool}` };
  });
}

let memo: { at: number; v: YieldRow[] } | null = null;
export async function realYield(): Promise<YieldRow[]> {
  if (memo && Date.now() - memo.at < 15 * 60_000) return memo.v;
  const [a, b] = await Promise.all([vaultRows().catch(() => [] as YieldRow[]), poolRows().catch(() => [] as YieldRow[])]);
  const v = [...a, ...b];
  memo = { at: Date.now(), v };
  return v;
}
