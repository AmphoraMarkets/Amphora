import { get, put } from "@vercel/blob";
import { BORROWS, LENDERS, quotesFor, type BorrowKey, type loadLenderData } from "./rates";
import { LEND_ASSETS, lendOffers, type LendAsset } from "./lend";

/**
 * Rate history recorded by Amphora every 30 minutes from the same live data the app shows.
 * Borrow: per lender and borrow asset (HYPE collateral), key "USDC:hyperlend".
 * Supply: per pool or vault and asset, key "supply:USDC:<lenderId or vault address>".
 * Points older than 7 days are thinned to one per 2 hours; 90 days are kept.
 * Public HyperEVM RPCs serve no historical state and DefiLlama's history is paid, so history starts
 * from when Amphora began recording.
 */
const PATH = "rate-history/v1.json";
const BUCKET_MS = 30 * 60_000;
const KEEP_MS = 92 * 24 * 3600_000;
const THIN_AFTER_MS = 7 * 24 * 3600_000;
const THIN_MS = 2 * 3600_000;
const NAMES_KEY = "_names";

export type RatePoint = [number, number];
type Store = Record<string, RatePoint[]> & { _names?: Record<string, string> };
let cache: { at: number; data: Store } | null = null;

export async function readRates(): Promise<Store> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return {};
  if (cache && Date.now() - cache.at < 60_000) return cache.data;
  try {
    const res = await get(PATH, { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return {};
    const data = (await new Response(res.stream).json()) as Store;
    cache = { at: Date.now(), data };
    return data;
  } catch {
    return cache?.data ?? {};
  }
}

/** Keeps the last week at full resolution and one point per 2 hours before that. */
function thin(pts: RatePoint[], now: number): RatePoint[] {
  const out: RatePoint[] = [];
  let bucket = -1;
  for (const p of pts) {
    if (now - p[0] >= KEEP_MS) continue;
    if (now - p[0] < THIN_AFTER_MS) { out.push(p); continue; }
    const b = Math.floor(p[0] / THIN_MS);
    if (b !== bucket) { out.push(p); bucket = b; }
  }
  return out;
}

export async function recordRates(rows: Awaited<ReturnType<typeof loadLenderData>>) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || rows.length === 0) return;
  const store = await readRates();
  const now = Date.now();
  const last = Math.max(0, ...Object.entries(store).filter(([k]) => k !== NAMES_KEY).map(([, p]) => (p as RatePoint[])[(p as RatePoint[]).length - 1]?.[0] ?? 0));
  if (now - last < BUCKET_MS) return;
  const add = (key: string, apy: number) => {
    if (!Number.isFinite(apy)) return;
    const pts = thin((store[key] as RatePoint[] | undefined) ?? [], now);
    pts.push([now, Math.round(apy * 1000) / 1000]);
    store[key] = pts;
  };
  for (const b of Object.keys(BORROWS) as BorrowKey[]) for (const q of quotesFor(rows, "HYPE", b)) add(`${b}:${q.lender.id}`, q.borrowApy);
  const names: Record<string, string> = { ...(store[NAMES_KEY] ?? {}) };
  for (const a of Object.keys(LEND_ASSETS) as LendAsset[]) {
    const offers = await lendOffers(a).catch(() => []);
    for (const o of offers) {
      const id = o.vault ?? o.lenderId;
      add(`supply:${a}:${id}`, o.apy);
      names[id] = o.name;
    }
  }
  // Drop series that stopped reporting more than the retention window ago.
  for (const k of Object.keys(store)) if (k !== NAMES_KEY && !(store[k] as RatePoint[]).some((p) => now - p[0] < KEEP_MS)) delete store[k];
  (store as Store)._names = names;
  await put(PATH, JSON.stringify(store), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  cache = { at: now, data: store };
}

export async function rateSeries(borrow: BorrowKey, days = 30) {
  const store = await readRates();
  const since = Date.now() - Math.min(90, days) * 86400_000;
  const out: { id: string; name: string; points: RatePoint[] }[] = [];
  for (const [key, pts] of Object.entries(store)) {
    if (key === NAMES_KEY || key.startsWith("supply:")) continue;
    const [b, id] = key.split(":");
    if (b !== borrow) continue;
    const name = Object.values(LENDERS).find((l) => l.id === id)?.name ?? id;
    out.push({ id, name, points: (pts as RatePoint[]).filter((p) => p[0] >= since) });
  }
  return out;
}

/** Supply APY history per pool / vault for one asset. */
export async function supplySeries(asset: LendAsset, days = 30) {
  const store = await readRates();
  const since = Date.now() - Math.min(90, days) * 86400_000;
  const names = store[NAMES_KEY] ?? {};
  const out: { id: string; name: string; points: RatePoint[] }[] = [];
  for (const [key, pts] of Object.entries(store)) {
    if (!key.startsWith(`supply:${asset}:`)) continue;
    const id = key.slice(`supply:${asset}:`.length);
    const p = (pts as RatePoint[]).filter((x) => x[0] >= since);
    if (p.length) out.push({ id, name: names[id] ?? Object.values(LENDERS).find((l) => l.id === id)?.name ?? `${id.slice(0, 6)}…`, points: p });
  }
  return out;
}
