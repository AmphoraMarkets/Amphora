import { get, put } from "@vercel/blob";
import { parseAbi, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS, dataProviderAbi } from "./aave";
import { morphoVaults } from "./morphoApi";

/**
 * Watches the risk parameters lenders and curators can change and turns every change into a dated event:
 * HyperLend / HypurrFi reserves (LTV, liquidation threshold and bonus, reserve factor, borrowing on/off, frozen,
 * paused, supply and borrow caps) and Morpho vaults (fee, markets added or dropped, big shifts in allocation).
 * Runs every 30 minutes; compares with the last snapshot kept in Blob.
 */
const STATE = "params/state-v1.json";
const FEED = "params/feed-v1.json";
const KEEP = 300;

const listAbi = parseAbi(["function getReservesList() view returns (address[])", "function getReserveCaps(address) view returns (uint256 borrowCap, uint256 supplyCap)"]);
const symAbi = parseAbi(["function symbol() view returns (string)"]);

export type ParamEvent = {
  at: number; protocol: string; protocolId: string; subject: string; asset?: string; vault?: string;
  field: string; from: string; to: string;
  /** "risk": makes existing positions less safe (LTV/threshold cut, freeze, pause). "info": everything else. */
  kind: "risk" | "info";
};
type Snap = Record<string, Record<string, string>>;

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

const pct = (bps: bigint) => `${(Number(bps) / 100).toFixed(2).replace(/\.00$/, "")}%`;

/** Current parameter snapshot: key → field → value (strings so they compare and display as-is). */
export async function snapshotParams(): Promise<{ snap: Snap; labels: Record<string, { protocol: string; protocolId: string; subject: string; asset?: string; vault?: string }> }> {
  const snap: Snap = {};
  const labels: Record<string, { protocol: string; protocolId: string; subject: string; asset?: string; vault?: string }> = {};
  await Promise.all(Object.entries(AAVE_MARKETS).map(async ([id, m]) => {
    const list = await evm.readContract({ address: m.pool, abi: listAbi, functionName: "getReservesList" });
    const [cfg, paused, caps, syms] = await Promise.all([
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData" as const, args: [a] as const })) }),
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getPaused" as const, args: [a] as const })) }),
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: m.dataProvider, abi: listAbi, functionName: "getReserveCaps" as const, args: [a] as const })) }),
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: a, abi: symAbi, functionName: "symbol" as const })) })
    ]);
    list.forEach((a: Address, i: number) => {
      if (cfg[i].status !== "success") return;
      const c = cfg[i].result as readonly [bigint, bigint, bigint, bigint, bigint, boolean, boolean, boolean, boolean, boolean];
      const sym = syms[i].status === "success" ? String(syms[i].result) : a.slice(0, 8);
      const key = `${id}:${a.toLowerCase()}`;
      labels[key] = { protocol: m.name, protocolId: id, subject: sym, asset: a.toLowerCase() };
      const cp = caps[i].status === "success" ? (caps[i].result as readonly [bigint, bigint]) : null;
      snap[key] = {
        "Max LTV": pct(c[1]), "Liquidation threshold": pct(c[2]), "Liquidation bonus": c[3] > 0n ? pct(c[3] - 10000n) : "0%",
        "Reserve factor": pct(c[4]), "Usable as collateral": String(c[5]), "Borrowing": c[6] ? "on" : "off",
        "Active": String(c[8]), "Frozen": String(c[9]), "Paused": paused[i].status === "success" ? String(paused[i].result) : "?",
        ...(cp ? { "Borrow cap": cp[0] === 0n ? "none" : cp[0].toString(), "Supply cap": cp[1] === 0n ? "none" : cp[1].toString() } : {})
      };
    });
  }).map((p) => p.catch(() => {})));
  const vaults = await morphoVaults().catch(() => []);
  for (const v of vaults) {
    if (!v.alloc) continue;
    const key = `vault:${v.address.toLowerCase()}`;
    labels[key] = { protocol: "Morpho vault", protocolId: "morpho", subject: v.name, vault: v.address.toLowerCase(), asset: v.asset.address.toLowerCase() };
    const markets = v.alloc.filter((a) => a.collateral !== "idle" && a.usd >= 1000);
    snap[key] = {
      "Performance fee": v.fee != null ? `${Math.round(v.fee * 100)}%` : "?",
      "Markets": markets.map((a) => `${a.collateral}@${Math.round(a.lltv * 1000) / 10}%`).sort().join(", "),
      // Allocation by market rounded to 10%, so only large moves count as a change.
      "Allocation": markets.map((a) => `${a.collateral}@${Math.round(a.lltv * 1000) / 10}%:${Math.round(a.share * 10) * 10}%`).sort().join(", ")
    };
  }
  return { snap, labels };
}

const RISK_FIELDS = new Set(["Max LTV", "Liquidation threshold"]);
function kindOf(field: string, from: string, to: string): ParamEvent["kind"] {
  if (RISK_FIELDS.has(field)) return parseFloat(to) < parseFloat(from) ? "risk" : "info";
  if (field === "Frozen" || field === "Paused") return to === "true" ? "risk" : "info";
  if (field === "Borrowing") return to === "off" ? "risk" : "info";
  if (field === "Usable as collateral") return to === "false" ? "risk" : "info";
  return "info";
}

/** Compares with the last snapshot, appends new events to the feed, and returns them. First run only records. */
export async function watchParams(): Promise<ParamEvent[]> {
  if (!hasBlob()) return [];
  const [{ snap, labels }, prev] = await Promise.all([snapshotParams(), readJson<{ at: number; snap: Snap }>(STATE)]);
  if (!Object.keys(snap).length) return [];
  const now = Date.now();
  const events: ParamEvent[] = [];
  if (prev) {
    for (const [key, fields] of Object.entries(snap)) {
      const old = prev.snap[key];
      if (!old) continue; // new reserve or vault: listed on first sight, no event
      for (const [f, to] of Object.entries(fields)) {
        const from = old[f];
        if (from === undefined || from === to || to === "?" || from === "?") continue;
        events.push({ at: now, ...labels[key], field: f, from, to, kind: kindOf(f, from, to) });
      }
    }
  }
  // Keep fields that failed to read this time from the previous snapshot, so a flaky read is not a change later.
  const merged: Snap = { ...(prev?.snap ?? {}) };
  for (const [k, v] of Object.entries(snap)) merged[k] = { ...(prev?.snap[k] ?? {}), ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== "?")) };
  await writeJson(STATE, { at: now, first: (prev as { first?: number } | null)?.first ?? prev?.at ?? now, snap: merged });
  if (events.length) {
    const feed = (await readJson<ParamEvent[]>(FEED)) ?? [];
    await writeJson(FEED, [...events, ...feed].slice(0, KEEP));
  }
  return events;
}

export async function paramFeed(): Promise<{ events: ParamEvent[]; watching: number; since: number | null }> {
  const [events, st] = await Promise.all([readJson<ParamEvent[]>(FEED), readJson<{ at: number; snap: Snap; first?: number }>(STATE)]);
  return { events: events ?? [], watching: st ? Object.keys(st.snap).length : 0, since: st?.first ?? st?.at ?? null };
}
