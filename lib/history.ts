import { get, put } from "@vercel/blob";
import type { RiskRow } from "./risk";

/**
 * Safe-LTV history, recorded whenever live risk data is computed and the last point is older than
 * the bucket size. Stored as one private JSON blob: { [coin]: [time, safeLtv, depth2Usd][] }.
 */
const PATH = "risk-history/v1.json";
const BUCKET_MS = 15 * 60_000;
const KEEP_MS = 7 * 24 * 3600_000;

export type Point = [number, number, number];
export type History = Record<string, Point[]>;

let cache: { at: number; data: History } | null = null;

export async function readHistory(): Promise<History> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return {};
  if (cache && Date.now() - cache.at < 60_000) return cache.data;
  try {
    const res = await get(PATH, { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return {};
    const data = (await new Response(res.stream).json()) as History;
    cache = { at: Date.now(), data };
    return data;
  } catch {
    return cache?.data ?? {};
  }
}

export async function recordRisk(rows: RiskRow[]) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || rows.length === 0) return;
  const hist = await readHistory();
  const now = Date.now();
  const last = Math.max(0, ...Object.values(hist).map((p) => p[p.length - 1]?.[0] ?? 0));
  if (now - last < BUCKET_MS) return;
  for (const r of rows) {
    const d2 = r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
    const pts = (hist[r.coin] ?? []).filter((p) => now - p[0] < KEEP_MS);
    pts.push([now, Math.round(r.safeLtv * 1e4) / 1e4, Math.round(d2)]);
    hist[r.coin] = pts;
  }
  await put(PATH, JSON.stringify(hist), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  cache = { at: now, data: hist };
}
