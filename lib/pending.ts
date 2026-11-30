import { get, put } from "@vercel/blob";
import { parseAbi, type Address, type Hex } from "viem";
import { evm } from "./onchain";
import { morphoMarkets, morphoVaults } from "./morphoApi";
import { grades } from "./grades";
import type { ParamEvent } from "./paramWatch";

/**
 * Pending-changes radar: what Morpho vault curators have queued behind their timelock and when it can take effect.
 * For every MetaMorpho vault on HyperEVM it reads the pending timelock and guardian, a pending cap for every market
 * with the vault's loan asset (new markets and cap raises), and markets scheduled for removal. Read on-chain; new
 * items are pushed to depositors and to webhooks once.
 */
const abi = parseAbi([
  "function timelock() view returns (uint256)",
  "function pendingTimelock() view returns (uint192 value, uint64 validAt)",
  "function guardian() view returns (address)",
  "function pendingGuardian() view returns (address value, uint64 validAt)",
  "function pendingCap(bytes32) view returns (uint192 value, uint64 validAt)",
  "function config(bytes32) view returns (uint184 cap, bool enabled, uint64 removableAt)"
]);

export type Pending = {
  key: string; vault: Address; vaultName: string; curator: string; asset: string; tvlUsd: number;
  kind: "cap" | "new-market" | "removal" | "timelock" | "guardian";
  what: string; from: string; to: string; validAt: number; marketId?: string; marketGrade?: string | null;
};

export async function pendingChanges(): Promise<Pending[]> {
  const [vs, mk, gs] = await Promise.all([morphoVaults(), morphoMarkets(), grades().catch(() => [])]);
  const g = new Map(gs.map((x) => [x.key, x.grade]));
  const out: Pending[] = [];
  await Promise.all(vs.filter((v) => v.tvlUsd >= 10_000).map(async (v) => {
    const cands = mk.filter((m) => m.loan.address.toLowerCase() === v.asset.address.toLowerCase() && m.collateral.symbol);
    const [base, caps, cfgs] = await Promise.all([
      evm.multicall({ allowFailure: true, contracts: [
        { address: v.address, abi, functionName: "timelock" }, { address: v.address, abi, functionName: "pendingTimelock" },
        { address: v.address, abi, functionName: "guardian" }, { address: v.address, abi, functionName: "pendingGuardian" }
      ] }),
      evm.multicall({ allowFailure: true, contracts: cands.map((m) => ({ address: v.address, abi, functionName: "pendingCap" as const, args: [m.id as Hex] as const })) }),
      evm.multicall({ allowFailure: true, contracts: cands.map((m) => ({ address: v.address, abi, functionName: "config" as const, args: [m.id as Hex] as const })) })
    ]);
    if (base[0].status !== "success") return; // not a V1 vault
    const common = { vault: v.address, vaultName: v.name, curator: v.curator, asset: v.asset.symbol, tvlUsd: v.tvlUsd };
    const tl = Number(base[0].result as bigint);
    const days = (s: number) => (s >= 86_400 ? `${+(s / 86_400).toFixed(1)} days` : `${Math.round(s / 3600)} h`);
    const units = (x: bigint) => Number(x) / 10 ** v.asset.decimals;
    const money = (x: bigint) => { const n = units(x) * (v.asset.priceUsd || 1); return n > 1e15 ? "unlimited" : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`; };
    if (base[1].status === "success") { const [val, at] = base[1].result as readonly [bigint, bigint]; if (at > 0n) out.push({ ...common, key: `${v.address}:timelock:${at}`, kind: "timelock", what: "Timelock", from: days(tl), to: days(Number(val)), validAt: Number(at) }); }
    if (base[3].status === "success") { const [val, at] = base[3].result as readonly [Address, bigint]; if (at > 0n) out.push({ ...common, key: `${v.address}:guardian:${at}`, kind: "guardian", what: "Guardian", from: base[2].status === "success" ? String(base[2].result) : "", to: val, validAt: Number(at) }); }
    cands.forEach((m, i) => {
      const name = `${m.collateral.symbol}/${m.loan.symbol} · ${Math.round(m.lltv * 1000) / 10}%`;
      const grade = g.get(`morpho:${m.id.toLowerCase()}`) ?? null;
      if (caps[i].status === "success") {
        const [val, at] = caps[i].result as readonly [bigint, bigint];
        const cur = cfgs[i].status === "success" ? (cfgs[i].result as readonly [bigint, boolean, bigint]) : null;
        if (at > 0n) out.push({ ...common, key: `${v.address}:cap:${m.id}:${at}`, kind: cur?.[1] ? "cap" : "new-market", what: cur?.[1] ? `Cap on ${name}` : `New market ${name}`, from: cur?.[1] ? money(cur[0]) : "not in vault", to: money(val), validAt: Number(at), marketId: m.id, marketGrade: grade });
      }
      if (cfgs[i].status === "success") {
        const [, , removableAt] = cfgs[i].result as readonly [bigint, boolean, bigint];
        if (removableAt > 0n) out.push({ ...common, key: `${v.address}:remove:${m.id}:${removableAt}`, kind: "removal", what: `Remove ${name}`, from: "in vault", to: "removed", validAt: Number(removableAt), marketId: m.id, marketGrade: grade });
      }
    });
  }));
  return out.sort((a, b) => a.validAt - b.validAt);
}

// ---- alerts for new pending items -----------------------------------------------------------------------------------
const STATE = "pending/seen-v1.json";
export async function watchPending(): Promise<{ items: Pending[]; events: ParamEvent[] }> {
  const items = await pendingChanges();
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { items, events: [] };
  let seen: Record<string, number> = {};
  try { const r = await get(STATE, { access: "private", useCache: false }); if (r && r.statusCode === 200) seen = (await new Response(r.stream).json()) as Record<string, number>; } catch { /* first run */ }
  const first = Object.keys(seen).length === 0;
  const now = Date.now();
  const fresh = items.filter((p) => !seen[p.key]);
  fresh.forEach((p) => { seen[p.key] = now; });
  for (const [k, t] of Object.entries(seen)) if (now - t > 60 * 86_400_000) delete seen[k];
  await put(STATE, JSON.stringify(seen), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  // On the very first run everything is "new"; record it without alerting.
  const events: ParamEvent[] = first ? [] : fresh.map((p) => ({ at: now, protocol: "Morpho", protocolId: "morpho", subject: p.vaultName, vault: p.vault.toLowerCase(), field: "Pending change", from: `${p.what}: ${p.from}`, to: `${p.to} from ${new Date(p.validAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`, kind: p.kind === "new-market" && p.marketGrade && p.marketGrade >= "C" ? "risk" : "info" }));
  return { items, events };
}
