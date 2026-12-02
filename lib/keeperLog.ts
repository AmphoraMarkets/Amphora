import { get, put } from "@vercel/blob";

/**
 * What Amphora's keepers did, two ways:
 *  - per job: the last run's summary (checked / acted / failed) for the status page;
 *  - per wallet: every transaction a keeper sent on someone's behalf, so they can see exactly what was done for them.
 */
export type KeeperRun = { at: number; checked: number; acted: number; failed: number; note?: string };
export type KeeperAction = { at: number; job: string; action: string; hash?: string };
const RUNS = "keepers/runs-v1.json";
const userPath = (u: string) => `keepers/log/${u.toLowerCase()}.json`;
const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

async function readJson<T>(path: string): Promise<T | null> {
  if (!hasBlob()) return null;
  try { const r = await get(path, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as T) : null; } catch { return null; }
}
const write = (path: string, v: unknown) => put(path, JSON.stringify(v), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });

export const KEEPER_JOBS: { id: string; name: string; everyMin: number; env: string }[] = [
  { id: "softLiq", name: "Soft liquidation (Morpho)", everyMin: 5, env: "PRE_LIQUIDATOR" },
  { id: "protect", name: "Auto-protect (Morpho)", everyMin: 5, env: "NEXT_PUBLIC_PROTECTOR" },
  { id: "stops", name: "Stop orders (Morpho)", everyMin: 5, env: "NEXT_PUBLIC_STOPS" },
  { id: "aaveGuard", name: "HyperLend / HypurrFi guard", everyMin: 5, env: "NEXT_PUBLIC_AAVE_GUARD" },
  { id: "felixGuard", name: "Felix guard", everyMin: 5, env: "NEXT_PUBLIC_FELIX_GUARD" },
  { id: "refinance", name: "Auto-refinance (Morpho)", everyMin: 30, env: "NEXT_PUBLIC_REFINANCER" },
  { id: "crossRefi", name: "Auto-refinance across lenders", everyMin: 30, env: "NEXT_PUBLIC_AUTO_REFI" },
  { id: "autoYield", name: "Auto-yield and auto-repay", everyMin: 30, env: "NEXT_PUBLIC_AUTO_YIELD" },
  { id: "yieldToHype", name: "Interest to HYPE", everyMin: 30, env: "NEXT_PUBLIC_YIELD_TO_HYPE" },
  { id: "rateOrders", name: "Rate orders", everyMin: 30, env: "NEXT_PUBLIC_RATE_ORDER" },
  { id: "autoRate", name: "Felix auto-rate", everyMin: 30, env: "KEEPER_PRIVATE_KEY" }
];

/** Summarize a keeper's return value: anything with a tx hash counts as acted, "error"/"failed" as failed. */
export function summarize(r: unknown): KeeperRun {
  const now = Date.now();
  if (!r || typeof r !== "object") return { at: now, checked: 0, acted: 0, failed: 0 };
  const o = r as Record<string, unknown>;
  if (typeof o.skipped === "string") return { at: now, checked: 0, acted: 0, failed: 0, note: o.skipped };
  if (typeof o.error === "string") return { at: now, checked: 0, acted: 0, failed: 1, note: o.error.slice(0, 120) };
  const list = (Array.isArray(o.results) ? o.results : Array.isArray(o.actions) ? o.actions : []) as Record<string, unknown>[];
  const text = (x: Record<string, unknown>) => String(x.status ?? x.result ?? "");
  const bad = list.filter((x) => /^(failed|error)/i.test(text(x)));
  // The first failure's reason goes on /status, so a failing job can be diagnosed without re-running it.
  const why = bad.length ? text(bad[0]).replace(/\s+/g, " ").slice(0, 140) : undefined;
  const checked = Number(o.checked ?? o.watched ?? list.length) || list.length;
  return { at: now, checked, acted: list.filter((x) => /0x[0-9a-f]{64}/i.test(text(x))).length, failed: bad.length, ...(why ? { note: `${checked} checked, ${bad.length} failed: ${why}` } : {}) };
}

const DAILY = "keepers/daily-v1.json";
export type KeeperDaily = Record<string, Record<string, { acted: number; failed: number }>>; // UTC day → job → totals

export async function recordRuns(results: Record<string, unknown>) {
  if (!hasBlob()) return;
  const prev = (await readJson<Record<string, KeeperRun>>(RUNS)) ?? {};
  for (const [k, v] of Object.entries(results)) prev[k] = summarize(v);
  await write(RUNS, prev).catch(() => {});
  // Daily totals for the launch-week view: only runs that did something are counted, last 30 days kept.
  const did = Object.entries(prev).filter(([k]) => k in results).filter(([, r]) => r.acted || r.failed);
  if (!did.length) return;
  const daily = (await readJson<KeeperDaily>(DAILY)) ?? {};
  const day = new Date().toISOString().slice(0, 10);
  const d = (daily[day] ??= {});
  for (const [k, r] of did) { const t = (d[k] ??= { acted: 0, failed: 0 }); t.acted += r.acted; t.failed += r.failed; }
  const keep = Object.keys(daily).sort().slice(-30);
  await write(DAILY, Object.fromEntries(keep.map((k) => [k, daily[k]]))).catch(() => {});
}
export const readKeeperDaily = async () => (await readJson<KeeperDaily>(DAILY)) ?? {};
export const readRuns = async () => (await readJson<Record<string, KeeperRun>>(RUNS)) ?? {};

/** Append to a wallet's keeper log (last 200 entries). */
export async function logAction(user: string, job: string, action: string, status: string) {
  if (!hasBlob() || !/^0x[0-9a-fA-F]{40}$/.test(user)) return;
  const hash = status.match(/0x[0-9a-f]{64}/i)?.[0];
  if (!hash) return; // only transactions that went out
  const list = (await readJson<KeeperAction[]>(userPath(user))) ?? [];
  list.unshift({ at: Date.now(), job, action, hash });
  await write(userPath(user), list.slice(0, 200)).catch(() => {});
}
export const readLog = async (user: string) => (await readJson<KeeperAction[]>(userPath(user))) ?? [];
