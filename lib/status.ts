import { get, put } from "@vercel/blob";
import { createPublicClient, http, type Address } from "viem";
import { elysium } from "./chains";
import { readIndex } from "./borrowerIndex";
import { evm, reserveStatuses } from "./onchain";
import { morphoVaults } from "./morphoApi";
import { swapQuote } from "./swap";
import { pendleMarkets } from "./pendle";
import { RISK_ORACLE, riskOracleAbi, assetKey } from "./riskOracle";
import { privateKeyToAccount } from "viem/accounts";
import { KEEPER_JOBS, readRuns } from "./keeperLog";
import { pauseState } from "./killSwitch";
import { errorsToday } from "./clientErrors";
import { checkRoles } from "./contractWatch";
import { readCanary } from "./routeCanary";

/**
 * Public status: each dependency Amphora relies on is probed, and the scheduled jobs leave a heartbeat.
 * The 5-minute health run calls `monitor()`, which opens an incident after two failed probes in a row and
 * closes it on the first good one, pushing both moments to everyone who subscribed on /status.
 */
export type Level = "ok" | "degraded" | "down" | "off";
export type Check = { id: string; name: string; group: "Chains" | "Data" | "Routing" | "Jobs" | "Keepers" | "Contracts"; status: Level; ms?: number; detail: string };
export type Incident = { id: string; name: string; from: number; to?: number; detail: string };
type State = { fails: Record<string, number>; open: Record<string, Incident>; history: Incident[] };

// HyperEVM checks use the same node list as the app and keepers (private RPC first, public nodes as fallback), so
// the status page reports what users and keepers actually get, not the rate limits of the public node alone.
const ely = createPublicClient({ chain: elysium, transport: http(undefined, { timeout: 8000, retryCount: 1 }) });
const STATE = "status/v1.json";
const beatPath = (job: string) => `status/beat-${job}.json`;
const JOBS: { id: string; name: string; everyMin: number }[] = [
  { id: "health", name: "Liquidation alerts and radar index (every 5 min)", everyMin: 5 },
  { id: "rates", name: "Rate alerts (every 30 min)", everyMin: 30 },
  { id: "digest", name: "Weekly digest (Mondays)", everyMin: 7 * 24 * 60 },
  { id: "smoke", name: "Live site test: pages, Borrow, Earn, API (hourly)", everyMin: 60 },
  { id: "routes", name: "Keeper swap routes simulated on live HyperEVM (hourly)", everyMin: 60 }
];

const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
async function readJson<T>(path: string): Promise<T | null> {
  if (!hasBlob()) return null;
  try {
    const r = await get(path, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return null;
    return (await new Response(r.stream).json()) as T;
  } catch { return null; }
}
const writeJson = (path: string, v: unknown) => put(path, JSON.stringify(v), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });

/** When each scheduled job last finished (ms), for the backup scheduler. */
export async function lastBeats(): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  for (const j of JOBS) out[j.id] = (await readJson<{ at: number }>(beatPath(j.id)))?.at ?? null;
  return out;
}

/** Scheduled jobs call this at the end of each run. */
export async function beat(job: string, ok = true, note?: string) {
  if (!hasBlob()) return;
  await writeJson(beatPath(job), { at: Date.now(), ok, ...(note ? { note: note.slice(0, 200) } : {}) }).catch(() => {});
}

async function timed<T>(fn: () => Promise<T>, ms = 10_000): Promise<{ v?: T; ms: number; err?: string }> {
  const t = Date.now();
  try {
    const v = await Promise.race([fn(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timed out")), ms))]);
    return { v, ms: Date.now() - t };
  } catch (e) { return { ms: Date.now() - t, err: String((e as Error).message ?? e).slice(0, 120) }; }
}
const ago = (s: number) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 172800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`);

export async function runChecks(): Promise<Check[]> {
  const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address, HYPE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as Address;
  const [head, elyHead, core, aave, morpho, kyber, pendle, idx, oracle, ...beats] = await Promise.all([
    timed(() => evm.getBlock()),
    timed(() => ely.getBlock()),
    timed(() => fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<Record<string, string>>; })),
    timed(() => reserveStatuses()),
    timed(() => morphoVaults()),
    timed(() => swapQuote(HYPE, USDC, 10n ** 18n)),
    timed(() => pendleMarkets()),
    timed(() => readIndex()),
    timed(async () => RISK_ORACLE ? ely.readContract({ address: RISK_ORACLE as Address, abi: riskOracleAbi, functionName: "latest", args: [assetKey("HYPE")] }) : null),
    ...JOBS.map((j) => timed(() => readJson<{ at: number; ok: boolean; note?: string }>(beatPath(j.id))))
  ]);
  const now = Date.now() / 1000;
  const out: Check[] = [];
  const block = (id: string, name: string, r: typeof head) => {
    if (r.err || !r.v) return out.push({ id, name, group: "Chains", status: "down", ms: r.ms, detail: r.err ?? "no block" });
    const age = now - Number(r.v.timestamp);
    out.push({ id, name, group: "Chains", status: age < 120 ? "ok" : age < 900 ? "degraded" : "down", ms: r.ms, detail: `block ${r.v.number.toLocaleString("en-US")} · ${ago(age)} old` });
  };
  block("hyperevm", "HyperEVM RPC", head);
  block("elysium", "Elysium RPC", elyHead);
  out.push(core.err ? { id: "hypercore", name: "Hyperliquid API", group: "Chains", status: "down", ms: core.ms, detail: core.err } : { id: "hypercore", name: "Hyperliquid API", group: "Chains", status: core.v?.HYPE ? "ok" : "degraded", ms: core.ms, detail: core.v?.HYPE ? `HYPE $${Number(core.v.HYPE).toFixed(2)}` : "no HYPE price" });
  out.push(aave.err ? { id: "aave", name: "HyperLend & HypurrFi reads", group: "Data", status: "down", ms: aave.ms, detail: aave.err } : { id: "aave", name: "HyperLend & HypurrFi reads", group: "Data", status: aave.v!.size ? "ok" : "degraded", ms: aave.ms, detail: `${aave.v!.size} reserve flags read` });
  out.push(morpho.err ? { id: "morpho", name: "Morpho vaults (on-chain)", group: "Data", status: "down", ms: morpho.ms, detail: morpho.err } : { id: "morpho", name: "Morpho vaults (on-chain)", group: "Data", status: morpho.v!.length ? "ok" : "degraded", ms: morpho.ms, detail: `${morpho.v!.length} vaults` });
  out.push(pendle.err ? { id: "pendle", name: "Pendle API", group: "Data", status: "degraded", ms: pendle.ms, detail: pendle.err } : { id: "pendle", name: "Pendle API", group: "Data", status: pendle.v!.length ? "ok" : "degraded", ms: pendle.ms, detail: `${pendle.v!.length} markets` });
  out.push(kyber.err ? { id: "kyber", name: "KyberSwap routing", group: "Routing", status: "down", ms: kyber.ms, detail: kyber.err } : { id: "kyber", name: "KyberSwap routing", group: "Routing", status: "ok", ms: kyber.ms, detail: `1 HYPE → $${Number(kyber.v!.routeSummary.amountOutUsd).toFixed(2)}` });
  // Radar index: how far behind the chain head, and how much history is filled.
  if (!idx.v) out.push({ id: "index", name: "Liquidation radar index", group: "Jobs", status: hasBlob() ? "degraded" : "off", ms: idx.ms, detail: idx.err ?? "not started" });
  else {
    const lag = head.v ? Number(head.v.number) - idx.v.head : 0;
    const filled = idx.v.head > idx.v.floor ? Math.min(100, ((idx.v.head - idx.v.tail) / (idx.v.head - idx.v.floor)) * 100) : 100;
    out.push({ id: "index", name: "Liquidation radar index", group: "Jobs", status: lag < 3000 ? "ok" : lag < 30000 ? "degraded" : "down", ms: idx.ms, detail: `${lag.toLocaleString("en-US")} blocks behind · history ${filled.toFixed(filled < 10 ? 1 : 0)}% filled` });
  }
  if (!RISK_ORACLE) out.push({ id: "oracle", name: "Risk oracle on Elysium", group: "Jobs", status: "off", detail: "not deployed yet" });
  else if (oracle.err || !oracle.v) out.push({ id: "oracle", name: "Risk oracle on Elysium", group: "Jobs", status: "down", ms: oracle.ms, detail: oracle.err ?? "no value" });
  else {
    // Posts happen on change or every ~3 h, so up to 4 h is normal. A low updater balance is flagged before posts stop.
    const age = now - Number((oracle.v as { updatedAt: number }).updatedAt);
    const upd = await timed(async () => ely.getBalance({ address: await ely.readContract({ address: RISK_ORACLE as Address, abi: riskOracleAbi, functionName: "updater" }) }));
    const gas = upd.v != null ? Number(upd.v) / 1e18 : null;
    const low = gas != null && gas < 0.005;
    out.push({ id: "oracle", name: "Risk oracle on Elysium", group: "Jobs", status: age >= 24 * 3600 ? "down" : age >= 4 * 3600 || low ? "degraded" : "ok", ms: oracle.ms, detail: `last post ${ago(age)} ago${gas != null ? ` · updater ${gas.toFixed(4)} HYPE${low ? ", top up soon" : ""}` : ""}` });
  }
  // Keepers: one gas wallet sends every automated transaction; each job reports its last run.
  const live = KEEPER_JOBS.filter((j) => j.env && process.env[j.env]);
  if (!process.env.KEEPER_PRIVATE_KEY || !live.length) out.push({ id: "keeper-gas", name: "Keeper gas wallet", group: "Keepers", status: "off", detail: "no keeper contract deployed yet" });
  else {
    const kb = await timed(() => evm.getBalance({ address: privateKeyToAccount(process.env.KEEPER_PRIVATE_KEY as `0x${string}`).address }));
    const hype = kb.v != null ? Number(kb.v) / 1e18 : null;
    out.push({ id: "keeper-gas", name: "Keeper gas wallet", group: "Keepers", status: hype == null ? "degraded" : hype < 0.01 ? "down" : hype < 0.05 ? "degraded" : "ok", ms: kb.ms, detail: hype == null ? kb.err ?? "balance unknown" : `${hype.toFixed(3)} HYPE${hype < 0.05 ? " · top up soon" : ""}` });
  }
  // Browser errors reported today: a spike usually means a broken release.
  const errs = await errorsToday().catch(() => null);
  if (errs != null && hasBlob()) out.push({ id: "browser-errors", name: "App errors in browsers (today)", group: "Jobs", status: errs > 500 ? "down" : errs > 100 ? "degraded" : "ok", detail: `${errs.toLocaleString("en-US")} reported` });
  const pause = await pauseState();
  if (pause.maxUsd) out.push({ id: "keeper-limit", name: "Guarded launch limit", group: "Keepers", status: "ok", detail: `keepers act on positions up to $${pause.maxUsd.toLocaleString("en-US")}` });
  if (pause.paused) out.push({ id: "keeper-pause", name: "Keeper emergency stop", group: "Keepers", status: "degraded", detail: `ON: keepers send no transactions${pause.reason ? ` · ${pause.reason}` : ""}` });
  const runs = await readRuns();
  for (const j of KEEPER_JOBS) {
    if (j.env && !process.env[j.env]) { out.push({ id: `k-${j.id}`, name: j.name, group: "Keepers", status: "off", detail: "contract not deployed yet" }); continue; }
    const r = runs[j.id];
    if (!r) { out.push({ id: `k-${j.id}`, name: j.name, group: "Keepers", status: "off", detail: "waiting for its first recorded run" }); continue; }
    const late = (Date.now() - r.at) / 60_000;
    const status: Level = late > j.everyMin * 12 ? "down" : r.failed > 0 || late > j.everyMin * 3 ? "degraded" : "ok";
    out.push({ id: `k-${j.id}`, name: j.name, group: "Keepers", status, detail: `last run ${ago(late * 60)} ago · ${r.note ?? `${r.checked} checked, ${r.acted} acted${r.failed ? `, ${r.failed} failed` : ""}`}` });
  }
  // Keeper swap routes: the hourly canary executes each route as an eth_call on live state.
  const canary = await readCanary();
  if (canary && Date.now() - canary.at < 3 * 3600_000) for (const r of canary.results)
    out.push({ id: `route-${r.name.split(" (")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`, name: `Swap route ${r.name}`, group: "Routing", status: r.ok ? "ok" : "degraded", detail: r.detail });
  // Roles on Amphora's own contracts: an unexpected owner or keeper change is treated as an outage.
  const roles = await timed(() => checkRoles(), 15_000);
  if (roles.err) out.push({ id: "roles", name: "Contract roles", group: "Contracts", status: "degraded", ms: roles.ms, detail: roles.err });
  else for (const r of roles.v ?? []) out.push({ id: `roles-${r.address.toLowerCase()}`, name: r.name, group: "Contracts", status: r.ok ? "ok" : "down", detail: r.detail });
  JOBS.forEach((j, i) => {
    const b = beats[i].v;
    if (!b) return out.push({ id: `job-${j.id}`, name: j.name, group: "Jobs", status: "off", detail: "waiting for its first recorded run" });
    const late = (Date.now() - b.at) / 60_000;
    out.push({ id: `job-${j.id}`, name: j.name, group: "Jobs", status: !b.ok ? "degraded" : late < j.everyMin * 3 ? "ok" : late < j.everyMin * 12 ? "degraded" : "down", detail: `last run ${ago(late * 60)} ago${b.ok ? "" : ` · ${b.note ?? "finished with errors"}`}` });
  });
  return out;
}

export const overall = (c: Check[]): Level => c.some((x) => x.status === "down") ? "down" : c.some((x) => x.status === "degraded") ? "degraded" : "ok";

export async function statusHistory(): Promise<{ open: Incident[]; history: Incident[] }> {
  const s = await readJson<State>(STATE);
  return { open: Object.values(s?.open ?? {}), history: s?.history ?? [] };
}

/**
 * Runs the probes, tracks consecutive failures and opens/closes incidents. Returns the notifications to send;
 * the caller (lib/alerts) delivers them to /status subscribers.
 */
export async function monitor(): Promise<{ checks: Check[]; notify: { title: string; body: string }[] }> {
  const checks = await runChecks();
  if (!hasBlob()) return { checks, notify: [] };
  const s: State = (await readJson<State>(STATE)) ?? { fails: {}, open: {}, history: [] };
  const notify: { title: string; body: string }[] = [];
  const now = Date.now();
  for (const c of checks) {
    if (c.status === "off") continue;
    // Low keeper gas alerts early (degraded), everything else when it is down.
    if (c.status === "down" || (c.id === "keeper-gas" && c.status === "degraded")) {
      s.fails[c.id] = (s.fails[c.id] ?? 0) + 1;
      if (s.fails[c.id] >= 2 && !s.open[c.id]) {
        s.open[c.id] = { id: c.id, name: c.name, from: now, detail: c.detail };
        notify.push({ title: c.id === "keeper-gas" ? "Amphora: keeper gas is low" : `Amphora: ${c.name} is down`, body: c.detail });
      }
    } else {
      s.fails[c.id] = 0;
      const inc = s.open[c.id];
      if (inc) {
        delete s.open[c.id];
        s.history = [{ ...inc, to: now }, ...s.history].slice(0, 40);
        notify.push({ title: `Amphora: ${c.name} is back`, body: `Recovered after ${ago((now - inc.from) / 1000)}.` });
      }
    }
  }
  await writeJson(STATE, s).catch(() => {});
  await recordUptime(checks, now).catch(() => {});
  return { checks, notify };
}

/* ── Uptime: one tally per day and group, kept 90 days ── */
export const GROUPS = ["Chains", "Data", "Routing", "Jobs", "Keepers", "Contracts"] as const;
type Tally = { n: number; down: number; degraded: number };
export type Uptime = Record<string, Partial<Record<Check["group"], Tally>>>; // "YYYY-MM-DD" (UTC) → group → tally
const UPTIME = "status/uptime-v1.json";

async function recordUptime(checks: Check[], now: number) {
  const u = (await readJson<Uptime>(UPTIME)) ?? {};
  const day = new Date(now).toISOString().slice(0, 10);
  const d = (u[day] ??= {});
  for (const g of GROUPS) {
    const live = checks.filter((c) => c.group === g && c.status !== "off");
    if (!live.length) continue;
    const t = (d[g] ??= { n: 0, down: 0, degraded: 0 });
    t.n++;
    if (live.some((c) => c.status === "down")) t.down++;
    else if (live.some((c) => c.status === "degraded")) t.degraded++;
  }
  const keep = Object.keys(u).sort().slice(-90);
  await writeJson(UPTIME, Object.fromEntries(keep.map((k) => [k, u[k]])));
}

/** Last 90 UTC days per group: share of 5-minute checks that were fully up, and the worst state seen that day. */
export async function uptime(days = 90): Promise<{ group: Check["group"]; pct: number | null; days: { day: string; level: Level | "none"; up: number | null }[] }[]> {
  const u = (await readJson<Uptime>(UPTIME)) ?? {};
  const list = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86400e3).toISOString().slice(0, 10));
  return GROUPS.map((g) => {
    let n = 0, ok = 0;
    const ds = list.map((day) => {
      const t = u[day]?.[g];
      if (!t || !t.n) return { day, level: "none" as const, up: null };
      n += t.n; ok += t.n - t.down;
      return { day, level: (t.down ? "down" : t.degraded ? "degraded" : "ok") as Level, up: (t.n - t.down) / t.n };
    });
    return { group: g, pct: n ? ok / n : null, days: ds };
  }).filter((r) => r.pct !== null || r.group !== "Contracts");
}
