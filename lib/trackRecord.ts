import { get, put } from "@vercel/blob";
import { parseAbi, type Address, type Hex } from "viem";
import { evm } from "./onchain";
import { AMPHORA_VAULT, LAUNCH_CAP_USD, OWN_MARKETS } from "./curator";
import { morphoVaults } from "./morphoApi";
import { KEEPER_JOBS, readKeeperDaily, readRuns } from "./keeperLog";
import { statusHistory, uptime } from "./status";
import { checkRoles } from "./contractWatch";
import { readLedger } from "./revenue";

/**
 * Amphora's public track record: what the vault earned, what the keepers did, how reliable the service was and whether
 * every contract is still held by the Safe. Everything is read from the chain or from the logs the keepers already
 * write; the only new record is one vault snapshot per UTC day, so the vault's history builds up from launch.
 */
export const VAULT_LAUNCH = "2026-12-02";
const SNAP = "track/vault-v1.json";
export type VaultSnap = { day: string; price: number; tvl: number };

const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
async function readJson<T>(path: string): Promise<T | null> {
  if (!hasBlob()) return null;
  try { const r = await get(path, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as T) : null; } catch { return null; }
}

const vaultAbi = parseAbi([
  "function convertToAssets(uint256) view returns (uint256)",
  "function totalAssets() view returns (uint256)",
  "function pendingCap(bytes32) view returns (uint192 value, uint64 validAt)",
  "function config(bytes32) view returns (uint184 cap, bool enabled, uint64 removableAt)",
  "function timelock() view returns (uint256)",
  "function owner() view returns (address)"
]);

/** USDC per vault share (MetaMorpho V1.1 shares carry 18 decimals against USDC's 6, so one share starts at 1.0). */
async function sharePrice(vault: Address) {
  const a = await evm.readContract({ address: vault, abi: vaultAbi, functionName: "convertToAssets", args: [10n ** 18n] });
  return Number(a) / 1e6;
}

/** Once per UTC day (called by the 30-minute cron): the vault's share price and size. */
export async function recordVaultSnapshot() {
  if (!AMPHORA_VAULT || !hasBlob()) return { skipped: "no vault or storage" };
  const day = new Date().toISOString().slice(0, 10);
  const list = (await readJson<VaultSnap[]>(SNAP)) ?? [];
  if (list.at(-1)?.day === day) return { skipped: "already recorded today" };
  const [price, tvl] = await Promise.all([sharePrice(AMPHORA_VAULT), evm.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "totalAssets" })]);
  list.push({ day, price, tvl: Number(tvl) / 1e6 });
  await put(SNAP, JSON.stringify(list.slice(-730)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { recorded: day, price };
}

export type TrackRecord = {
  vault: null | {
    address: Address; owner: Address; tvlUsd: number; sharePrice: number; launchCapUsd: number; timelockH: number; apyNow: number; fee: number;
    sinceLaunchApy: number | null; days: number; history: VaultSnap[];
    markets: { id: string; name: string; usd: number; capUsd: number; supplyApy: number; liquidUsd: number }[];
    pending: { id: string; capUsd: number; validAt: number }[];
  };
  keepers: { jobs: { id: string; name: string; acted30: number; failed30: number; lastRun: number | null }[]; acted30: number; failed30: number; protective30: number };
  reliability: { groups: { group: string; pct: number | null }[]; incidents30: number; open: number };
  contracts: { total: number; ok: number; issues: { name: string; detail: string }[] };
  liquidations: { count: number; earnedUsd: number };
  at: number;
};

const PROTECTIVE = new Set(["protect", "aaveGuard", "felixGuard", "softLiq", "stops"]);

export async function trackRecord(): Promise<TrackRecord> {
  const since = Date.now() - 30 * 86400e3;
  const [vaults, daily, runs, up, hist, roles, ledger, snaps] = await Promise.all([
    AMPHORA_VAULT ? morphoVaults().catch(() => []) : Promise.resolve([]),
    readKeeperDaily(), readRuns(), uptime(30).catch(() => []), statusHistory().catch(() => ({ open: [], history: [] })),
    checkRoles().catch(() => []), readLedger().catch(() => []), readJson<VaultSnap[]>(SNAP)
  ]);

  let vault: TrackRecord["vault"] = null;
  if (AMPHORA_VAULT) {
    const v = vaults.find((x) => x.address.toLowerCase() === AMPHORA_VAULT.toLowerCase());
    const [price, owner, tl] = await Promise.all([
      sharePrice(AMPHORA_VAULT).catch(() => 1),
      evm.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "owner" }).catch(() => "0x" as Address),
      evm.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "timelock" }).catch(() => 0n)
    ]);
    const alloc = v?.alloc ?? [];
    const caps = await Promise.all(alloc.map((a) => evm.readContract({ address: AMPHORA_VAULT as Address, abi: vaultAbi, functionName: "config", args: [a.marketId as Hex] }).then((c) => Number(c[0]) / 1e6).catch(() => 0)));
    const pend = await Promise.all(OWN_MARKETS.map((id) => evm.readContract({ address: AMPHORA_VAULT as Address, abi: vaultAbi, functionName: "pendingCap", args: [id as Hex] }).then((p) => ({ id, capUsd: Number(p[0]) / 1e6, validAt: Number(p[1]) * 1000 })).catch(() => null)));
    const history = snaps ?? [];
    const first = history[0];
    const days = Math.max(0, Math.round((Date.now() - Date.parse(VAULT_LAUNCH)) / 86400e3));
    // An annualised figure from under a week of history says more about noise than about the vault.
    const span = first ? (Date.now() - Date.parse(first.day)) / 86400e3 : 0;
    const sinceLaunchApy = first && span >= 7 && first.price > 0 ? (Math.pow(price / first.price, 365 / span) - 1) * 100 : null;
    vault = {
      address: AMPHORA_VAULT, owner: owner as Address, tvlUsd: v?.tvlUsd ?? 0, sharePrice: price, launchCapUsd: LAUNCH_CAP_USD, timelockH: Number(tl) / 3600,
      apyNow: v?.apy ?? 0, fee: v?.fee ?? 0.1, sinceLaunchApy, days, history,
      markets: alloc.map((a, i) => ({ id: a.marketId, name: `${a.collateral} · ${Math.round(a.lltv * 1000) / 10}%`, usd: a.usd, capUsd: caps[i], supplyApy: a.supplyApy, liquidUsd: a.liquidUsd })).sort((x, y) => y.capUsd - x.capUsd),
      pending: pend.filter((p): p is NonNullable<typeof p> => !!p && p.validAt > 0)
    };
  }

  const days30 = Object.entries(daily).filter(([d]) => Date.parse(d) >= since - 86400e3);
  const jobs = KEEPER_JOBS.filter((j) => !!process.env[j.env]).map((j) => {
    let acted = 0, failed = 0;
    for (const [, byJob] of days30) { acted += byJob[j.id]?.acted ?? 0; failed += byJob[j.id]?.failed ?? 0; }
    return { id: j.id, name: j.name, acted30: acted, failed30: failed, lastRun: runs[j.id]?.at ?? null };
  });

  return {
    vault,
    keepers: { jobs, acted30: jobs.reduce((a, j) => a + j.acted30, 0), failed30: jobs.reduce((a, j) => a + j.failed30, 0), protective30: jobs.filter((j) => PROTECTIVE.has(j.id)).reduce((a, j) => a + j.acted30, 0) },
    reliability: { groups: up.map((g) => ({ group: g.group, pct: g.pct })), incidents30: hist.history.filter((i) => i.from >= since).length + hist.open.length, open: hist.open.length },
    contracts: { total: roles.length, ok: roles.filter((r) => r.ok).length, issues: roles.filter((r) => !r.ok).map((r) => ({ name: r.name, detail: r.detail })) },
    liquidations: { count: ledger.length, earnedUsd: ledger.reduce((a, e) => a + e.earnedUsd, 0) },
    at: Date.now()
  };
}
