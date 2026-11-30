import { morphoVaults } from "./morphoApi";
import { grades } from "./grades";
import { realYield } from "./realYield";

/**
 * Curator scorecard: every Morpho vault on HyperEVM grouped by the team that curates it, scored on what it lends to
 * (the vault's Amphora grade, money in C/D-graded or 91.5%+ LLTV markets), whether it paid what it showed, how much
 * depositors can withdraw now, and how actively it moves money (reallocations over 30 days).
 */
export type CuratorVault = { address: string; name: string; asset: string; tvlUsd: number; grade: string | null; score: number | null; weakShare: number; highLltvShare: number; liquidShare: number | null; paid30: number | null; shown30: number | null; fee: number | null };
export type Curator = { name: string; aumUsd: number; vaults: CuratorVault[]; score: number; grade: "A" | "B" | "C" | "D"; weakShare: number; highLltvShare: number; liquidShare: number; yieldGap: number | null; moves30: number; movedUsd30: number };

const KNOWN = ["MEV Capital", "Gauntlet", "Felix", "RockawayX", "K3", "Hyperithm", "Re7", "Steakhouse", "Hyperbeat", "Clearstar", "Morpho"];
const nameOf = (curator: string, vault: string) => {
  if (curator && !/^0x[0-9a-fA-F]{40}$/.test(curator)) return curator;
  return KNOWN.find((k) => vault.toLowerCase().startsWith(k.toLowerCase())) ?? vault.split(" ")[0];
};
const letter = (s: number) => (s >= 0.85 ? "A" : s >= 0.7 ? "B" : s >= 0.55 ? "C" : "D") as Curator["grade"];
const wavg = <T,>(xs: T[], v: (x: T) => number | null, w: (x: T) => number) => { const ok = xs.filter((x) => v(x) != null); const tw = ok.reduce((a, x) => a + w(x), 0); return tw ? ok.reduce((a, x) => a + v(x)! * w(x), 0) / tw : null; };

async function reallocations(): Promise<Map<string, { n: number; usd: number }>> {
  const since = Math.floor(Date.now() / 1000) - 30 * 86_400;
  const out = new Map<string, { n: number; usd: number }>();
  type R = { timestamp: number; type: string; assets: number | string; vault: { address: string; asset: { decimals: number; price: { usd: number | null } | null } } };
  for (let skip = 0; skip < 3000; skip += 1000) {
    const r = await fetch("https://blue-api.morpho.org/graphql", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ query: `{ vaultReallocates(first: 1000, skip: ${skip}, where: { chainId_in: [999], timestamp_gte: ${since} }, orderBy: Timestamp, orderDirection: Desc) { items { timestamp type assets vault { address asset { decimals price { usd } } } } } }` }) });
    const items = ((await r.json()) as { data?: { vaultReallocates: { items: R[] } } }).data?.vaultReallocates.items ?? [];
    for (const x of items) {
      if (x.type !== "ReallocateSupply") continue;
      const k = x.vault.address.toLowerCase(), e = out.get(k) ?? { n: 0, usd: 0 };
      e.n++; e.usd += (Number(x.assets) / 10 ** x.vault.asset.decimals) * (x.vault.asset.price?.usd ?? 1);
      out.set(k, e);
    }
    if (items.length < 1000) break;
  }
  return out;
}

let memo: { at: number; v: Curator[] } | null = null;
export async function curators(): Promise<Curator[]> {
  if (memo && Date.now() - memo.at < 15 * 60_000) return memo.v;
  const [vs, gs, ry, moves] = await Promise.all([morphoVaults(), grades().catch(() => []), realYield().catch(() => []), reallocations().catch(() => new Map())]);
  const g = new Map(gs.map((x) => [x.key, x]));
  const y = new Map(ry.map((x) => [x.key, x]));
  const groups = new Map<string, CuratorVault[]>();
  for (const v of vs.filter((x) => x.tvlUsd >= 50_000)) {
    const vg = g.get(`vault:${v.address.toLowerCase()}`);
    const alloc = (v.alloc ?? []).filter((a) => a.collateral !== "idle");
    const tot = (v.alloc ?? []).reduce((a, x) => a + x.usd, 0) || 1;
    const weak = alloc.filter((a) => { const mg = g.get(`morpho:${a.marketId.toLowerCase()}`); return mg ? mg.grade === "C" || mg.grade === "D" : false; }).reduce((s, a) => s + a.usd, 0) / tot;
    const hi = alloc.filter((a) => a.lltv >= 0.915).reduce((s, a) => s + a.usd, 0) / tot;
    const yr = y.get(`vault:${v.address.toLowerCase()}`)?.windows.find((w) => w.days === 30);
    const row: CuratorVault = { address: v.address, name: v.name, asset: v.asset.symbol, tvlUsd: v.tvlUsd, grade: vg?.grade ?? null, score: vg ? vg.score : null, weakShare: weak, highLltvShare: hi, liquidShare: v.liquidShare ?? null, paid30: yr?.realized ?? null, shown30: yr?.advertised ?? null, fee: v.fee ?? null };
    const n = nameOf(v.curator, v.name);
    groups.set(n, [...(groups.get(n) ?? []), row]);
  }
  const v: Curator[] = [...groups.entries()].map(([name, list]) => {
    const w = (x: CuratorVault) => x.tvlUsd;
    const score = wavg(list, (x) => x.score, w) ?? 0.6;
    const gap = wavg(list, (x) => (x.paid30 != null && x.shown30 != null ? x.paid30 - x.shown30 : null), w);
    const mv = list.reduce((a, x) => { const m = moves.get(x.address.toLowerCase()); return { n: a.n + (m?.n ?? 0), usd: a.usd + (m?.usd ?? 0) }; }, { n: 0, usd: 0 });
    return {
      name, aumUsd: list.reduce((a, x) => a + x.tvlUsd, 0), vaults: list.sort((a, b) => b.tvlUsd - a.tvlUsd), score, grade: letter(score),
      weakShare: wavg(list, (x) => x.weakShare, w) ?? 0, highLltvShare: wavg(list, (x) => x.highLltvShare, w) ?? 0, liquidShare: wavg(list, (x) => x.liquidShare, w) ?? 1,
      yieldGap: gap, moves30: mv.n, movedUsd30: mv.usd
    };
  }).sort((a, b) => b.aumUsd - a.aumUsd);
  memo = { at: Date.now(), v };
  return v;
}
