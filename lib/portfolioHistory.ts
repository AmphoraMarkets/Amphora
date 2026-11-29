import { get, put } from "@vercel/blob";
import type { NetSummary } from "./net";

/**
 * Daily portfolio snapshots per wallet, recorded when the wallet's summary is loaded (dashboard, digest).
 * One point per UTC day: net worth in lending and the net interest rate that day. Kept for 400 days.
 */
export type Point = { d: string; worth: number; netYear: number };
const path = (w: string) => `portfolio/${w.toLowerCase()}.json`;
const lastWrite = new Map<string, number>();

export async function readHistory(wallet: string): Promise<Point[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try {
    const res = await get(path(wallet), { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return [];
    return (await new Response(res.stream).json()) as Point[];
  } catch { return []; }
}

export async function recordSnapshot(wallet: string, s: NetSummary) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || !s.lines.length) return;
  const k = wallet.toLowerCase();
  if (Date.now() - (lastWrite.get(k) ?? 0) < 3600_000) return; // at most hourly per instance
  lastWrite.set(k, Date.now());
  const pts = await readHistory(wallet);
  const d = new Date().toISOString().slice(0, 10);
  const p: Point = { d, worth: Math.round(s.netWorthUsd * 100) / 100, netYear: Math.round(s.netYearUsd * 100) / 100 };
  const next = [...pts.filter((x) => x.d !== d), p].sort((a, b) => a.d.localeCompare(b.d)).slice(-400);
  await put(path(wallet), JSON.stringify(next), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

/** Estimated interest earned (or paid, if negative) since tracking began: each day's net rate / 365, summed. */
export function accrued(pts: Point[]) {
  return pts.reduce((a, p) => a + p.netYear / 365, 0);
}
