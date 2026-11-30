import { get, put } from "@vercel/blob";

/**
 * Emergency stop for every keeper. Flip it from /api/admin/keepers (or set KEEPERS_PAUSED=1 in Vercel): the scheduled
 * jobs keep running their checks and alerts but send no transaction until it is turned back on. No redeploy needed.
 */
export type Pause = { paused: boolean; reason?: string; at?: number; maxUsd?: number | null; canary?: string[] | null };
const PATH = "keepers/pause.json";

export async function pauseState(): Promise<Pause> {
  const envMax = Number(process.env.KEEPER_MAX_USD) > 0 ? Number(process.env.KEEPER_MAX_USD) : null;
  let p: Pause = { paused: false };
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try { const r = await get(PATH, { access: "private", useCache: false }); if (r && r.statusCode === 200) p = (await new Response(r.stream).json()) as Pause; } catch { /* keep defaults */ }
  }
  if (p.maxUsd === undefined) p.maxUsd = envMax;
  if (p.canary === undefined && process.env.KEEPER_CANARY) p.canary = process.env.KEEPER_CANARY.split(",").map((a) => a.trim()).filter((a) => /^0x[0-9a-fA-F]{40}$/.test(a));
  if (process.env.KEEPERS_PAUSED === "1") return { ...p, paused: true, reason: "KEEPERS_PAUSED=1 in the environment" };
  return p;
}

/**
 * Guarded launch: the largest position (debt in USD) keepers act on. Larger positions are checked and reported but not
 * touched, so a bug early on can only ever affect small loans. null = no limit. Read once per run.
 */
let limitMemo: { at: number; v: number | null } | null = null;
export async function keeperMaxUsd(): Promise<number | null> {
  if (limitMemo && Date.now() - limitMemo.at < 30_000) return limitMemo.v;
  const v = (await pauseState()).maxUsd ?? null;
  limitMemo = { at: Date.now(), v };
  return v;
}
/** A status string when the position is above the launch limit, else null. */
export async function overLimit(usd: number): Promise<string | null> {
  const max = await keeperMaxUsd();
  return max != null && usd > max ? `skipped: $${Math.round(usd).toLocaleString("en-US")} is above the launch limit of $${max.toLocaleString("en-US")}` : null;
}

/**
 * Canary phase: while a wallet list is set, keepers act only for those wallets and the app shows the loan tools only
 * to them. null = open to everyone.
 */
let canaryMemo: { at: number; v: Set<string> | null } | null = null;
export async function canaryList(): Promise<Set<string> | null> {
  if (canaryMemo && Date.now() - canaryMemo.at < 30_000) return canaryMemo.v;
  const list = (await pauseState()).canary;
  const v = list && list.length ? new Set(list.map((a) => a.toLowerCase())) : null;
  canaryMemo = { at: Date.now(), v };
  return v;
}
/** Tests and scripts: forget the cached limit and canary list. */
export function resetLaunchMemo() { limitMemo = null; canaryMemo = null; }
export async function canaryAllows(user: string) { const c = await canaryList(); return !c || c.has(user.toLowerCase()); }

/** Launch guards for one keeper action: canary wallet list first, then the size limit. */
export async function launchGuard(user: string, usd: number): Promise<string | null> {
  if (!(await canaryAllows(user))) return "skipped: canary phase, this wallet is not on the test list";
  return overLimit(usd);
}
export const setPause = (p: Pause) => put(PATH, JSON.stringify({ ...p, at: Date.now() }), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
