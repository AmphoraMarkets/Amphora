import { get, put } from "@vercel/blob";
import { BORROWS, LENDERS, quotesFor, type BorrowKey, type loadLenderData } from "./rates";

/**
 * Borrow-rate history per lender and borrow asset, recorded by Amphora every 30 minutes from the same
 * live data the route race uses (HYPE collateral). Stored as { "USDC:hyperlend": [time, apyPct][] }.
 * Public HyperEVM RPCs serve no historical state and DefiLlama's history is paid, so history starts
 * from when Amphora began recording.
 */
const PATH = "rate-history/v1.json";
const BUCKET_MS = 30 * 60_000;
const KEEP_MS = 35 * 24 * 3600_000;

export type RatePoint = [number, number];
type Store = Record<string, RatePoint[]>;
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

export async function recordRates(rows: Awaited<ReturnType<typeof loadLenderData>>) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || rows.length === 0) return;
  const store = await readRates();
  const now = Date.now();
  const last = Math.max(0, ...Object.values(store).map((p) => p[p.length - 1]?.[0] ?? 0));
  if (now - last < BUCKET_MS) return;
  for (const b of Object.keys(BORROWS) as BorrowKey[]) {
    for (const q of quotesFor(rows, "HYPE", b)) {
      const key = `${b}:${q.lender.id}`;
      const pts = (store[key] ?? []).filter((p) => now - p[0] < KEEP_MS);
      pts.push([now, Math.round(q.borrowApy * 1000) / 1000]);
      store[key] = pts;
    }
  }
  await put(PATH, JSON.stringify(store), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  cache = { at: now, data: store };
}

export async function rateSeries(borrow: BorrowKey, days = 30) {
  const store = await readRates();
  const since = Date.now() - days * 86400_000;
  const out: { id: string; name: string; points: RatePoint[] }[] = [];
  for (const [key, pts] of Object.entries(store)) {
    const [b, id] = key.split(":");
    if (b !== borrow) continue;
    const name = Object.values(LENDERS).find((l) => l.id === id)?.name ?? id;
    out.push({ id, name, points: pts.filter((p) => p[0] >= since) });
  }
  return out;
}
