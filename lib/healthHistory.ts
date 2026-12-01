import { get, put } from "@vercel/blob";

/**
 * Health-factor history per wallet: at most one point an hour, recorded whenever the wallet's loans are read
 * (dashboard, and every 5 minutes for wallets with alerts). Kept for 30 days.
 */
export type HealthPoint = { t: number; loans: Record<string, number> }; // loan key (e.g. aave:hyperlend) → health factor
const path = (w: string) => `health/${w.toLowerCase()}.json`;
const lastWrite = new Map<string, number>();
const KEEP_MS = 30 * 86400_000;

export async function readHealth(wallet: string): Promise<HealthPoint[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try {
    const res = await get(path(wallet), { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return [];
    return (await new Response(res.stream).json()) as HealthPoint[];
  } catch { return []; }
}

export async function recordHealth(wallet: string, loans: Record<string, number>) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || !Object.keys(loans).length) return;
  const k = wallet.toLowerCase();
  if (Date.now() - (lastWrite.get(k) ?? 0) < 3600_000) return; // this instance wrote in the last hour
  lastWrite.set(k, Date.now());
  const pts = await readHealth(wallet);
  const now = Date.now();
  if (pts.length && now - pts[pts.length - 1].t < 55 * 60_000) return; // another instance did
  const clean = Object.fromEntries(Object.entries(loans).filter(([, v]) => Number.isFinite(v) && v > 0).map(([key, v]) => [key, Math.round(Math.min(v, 99) * 1000) / 1000]));
  const next = [...pts.filter((p) => now - p.t < KEEP_MS), { t: now, loans: clean }];
  await put(path(wallet), JSON.stringify(next), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}
