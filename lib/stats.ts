import { get, put, list } from "@vercel/blob";
import { createHash } from "crypto";

/**
 * Anonymous usage counters, one private blob per UTC day. Wallets are stored only as salted hashes.
 * Small read-modify-write per event: good for early traffic; move to a KV store if it grows.
 */
type Day = { wallets: Record<string, 1>; connects: number; tx: Record<string, number>; usd: Record<string, number>; opens?: Record<string, number> };
export const FEATURES = ["borrow", "repay", "refinance", "felix", "swap", "lend", "stake", "leverage", "hedge", "bridge", "claim", "other"] as const;
export type Feature = (typeof FEATURES)[number];

const salt = () => process.env.STATS_SALT ?? process.env.CRON_SECRET ?? "amphora";
const hashWallet = (a: string) => createHash("sha256").update(salt() + a.toLowerCase()).digest("hex").slice(0, 16);
const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const path = (d: string) => `stats/v1/${d}.json`;

async function readDay(d: string): Promise<Day> {
  const empty: Day = { wallets: {}, connects: 0, tx: {}, usd: {} };
  if (!process.env.BLOB_READ_WRITE_TOKEN) return empty;
  try {
    const res = await get(path(d), { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return empty;
    return { ...empty, ...((await new Response(res.stream).json()) as Day) };
  } catch { return empty; }
}

/** Which loan / earn tools people open (no wallet attached), to see what is used before trimming the app. */
export async function recordOpen(tool: string) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || !/^[a-z0-9-]{2,40}$/.test(tool)) return;
  const d = dayKey();
  const day = await readDay(d);
  day.opens = day.opens ?? {};
  if (!(tool in day.opens) && Object.keys(day.opens).length >= 200) return;
  day.opens[tool] = (day.opens[tool] ?? 0) + 1;
  await put(path(d), JSON.stringify(day), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

export async function recordEvent(e: { type: "connect" | "tx"; address: string; feature?: Feature; usd?: number }) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const d = dayKey();
  const day = await readDay(d);
  day.wallets[hashWallet(e.address)] = 1;
  if (e.type === "connect") day.connects++;
  else {
    const f = e.feature ?? "other";
    day.tx[f] = (day.tx[f] ?? 0) + 1;
    if (e.usd && e.usd > 0 && e.usd < 50_000_000) day.usd[f] = (day.usd[f] ?? 0) + e.usd;
  }
  await put(path(d), JSON.stringify(day), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

export async function readStats(days = 30) {
  const out: { day: string; wallets: number; connects: number; tx: Record<string, number>; usd: Record<string, number>; opens: Record<string, number> }[] = [];
  const all = new Set<string>();
  const keys = Array.from({ length: days }, (_, j) => dayKey(Date.now() - (days - 1 - j) * 86400_000));
  const all_ = await Promise.all(keys.map((d) => readDay(d)));
  for (let j = 0; j < days; j++) {
    const d = keys[j];
    const x = all_[j];
    Object.keys(x.wallets).forEach((w) => all.add(w));
    out.push({ day: d, wallets: Object.keys(x.wallets).length, connects: x.connects, tx: x.tx, usd: x.usd, opens: x.opens ?? {} });
  }
  return { days: out, uniqueWallets: all.size };
}

export async function alertSubscribers() {
  try {
    const res = await get("alerts/v1.json", { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return 0;
    const s = (await new Response(res.stream).json()) as Record<string, { rules: unknown[] }>;
    return Object.keys(s).length;
  } catch { return 0; }
}
void list;
