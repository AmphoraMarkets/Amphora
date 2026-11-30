import { get, put } from "@vercel/blob";
import { createHash } from "crypto";

/**
 * Errors that happen in people's browsers, grouped by message and page, one private blob per UTC day.
 * No wallet, IP or user agent string is stored: only the message, where it happened and a coarse device class.
 */
export type ErrRow = { msg: string; path: string; src?: string; device: string; count: number; first: number; last: number };
type Day = Record<string, ErrRow>;
const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const file = (d: string) => `errors/v1/${d}.json`;
const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

async function readDay(d: string): Promise<Day> {
  if (!hasBlob()) return {};
  try { const r = await get(file(d), { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Day) : {}; } catch { return {}; }
}

/** Strip anything that could identify a person or wallet from a message before it is stored. */
export function clean(s: string, max = 300) {
  return s.replace(/0x[0-9a-fA-F]{40,}/g, "0x…").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "…@…").replace(/\b\d{6,}\b/g, "#").replace(/\s+/g, " ").trim().slice(0, max);
}

export async function recordClientError(e: { msg: string; path: string; src?: string; device: string }) {
  if (!hasBlob()) return;
  const d = dayKey();
  const day = await readDay(d);
  const sig = createHash("sha1").update(`${e.msg}|${e.path}`).digest("hex").slice(0, 12);
  const now = Date.now();
  if (!day[sig] && Object.keys(day).length >= 300) return; // a flood of unique junk must not grow the file
  day[sig] = day[sig] ? { ...day[sig], count: day[sig].count + 1, last: now } : { ...e, count: 1, first: now, last: now };
  await put(file(d), JSON.stringify(day), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

/** Most frequent browser errors over the last `days` days. */
export async function topClientErrors(days = 7, limit = 30) {
  const all: Record<string, ErrRow> = {};
  const keys = Array.from({ length: days }, (_, j) => dayKey(Date.now() - j * 86400_000));
  for (const day of await Promise.all(keys.map(readDay))) for (const [k, r] of Object.entries(day)) {
    const a = all[k];
    all[k] = a ? { ...a, count: a.count + r.count, first: Math.min(a.first, r.first), last: Math.max(a.last, r.last) } : r;
  }
  const rows = Object.values(all).sort((a, b) => b.count - a.count);
  return { total: rows.reduce((s, r) => s + r.count, 0), rows: rows.slice(0, limit) };
}

/** Today's total, for the status page and the spike alert. */
export async function errorsToday() {
  const day = await readDay(dayKey());
  return Object.values(day).reduce((s, r) => s + r.count, 0);
}
