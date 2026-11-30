import { get, put } from "@vercel/blob";
import { aaveXray, felixXray } from "./lenderXray";
import { readOracles, type OracleRow } from "./oracles";
import { badDebt } from "./badDebt";
import { loadRisk } from "./riskdata";
import { morphoVaults } from "./morphoApi";
import { riskCoin } from "./vaultFlags";
import type { RiskRow } from "./risk";

/**
 * Safety grades: one A–D grade per lender (HyperLend, HypurrFi, Felix) and per sizeable Morpho market, from five
 * plain checks. Each check scores 0–1; the grade is the weighted average of the checks that apply.
 *  - Oracle (30): prices in line with Hyperliquid and fresh, weighted by how much supply sits on each feed.
 *  - Liquidation depth (30): liquidation thresholds at or below Amphora's depth-based line for the collateral.
 *  - Bad debt (15): shortfall as a share of what is borrowed (Felix: system collateral ratio instead).
 *  - Withdrawals (15): share of supply that can leave right now.
 *  - Concentration (10): share of debt held by the five largest borrowers (Morpho only, from Morpho's API).
 */
export type Check = { key: "oracle" | "depth" | "badDebt" | "liquidity" | "concentration"; label: string; score: number; weight: number; note: string };
export type Grade = { key: string; kind: "lender" | "morpho" | "vault"; name: string; href: string; sizeUsd: number; score: number; grade: "A" | "B" | "C" | "D"; checks: Check[] };

const W = { oracle: 30, depth: 30, badDebt: 15, liquidity: 15, concentration: 10 } as const;
const LABEL = { oracle: "Oracle", depth: "Liquidation depth", badDebt: "Bad debt", liquidity: "Withdrawals", concentration: "Concentration" } as const;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const pc = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
export const letter = (s: number): Grade["grade"] => (s >= 0.85 ? "A" : s >= 0.7 ? "B" : s >= 0.55 ? "C" : "D");
const chk = (key: Check["key"], score: number, note: string): Check => ({ key, label: LABEL[key], score: clamp(score), weight: W[key], note });
const finish = (g: Omit<Grade, "score" | "grade">): Grade => {
  const w = g.checks.reduce((a, c) => a + c.weight, 0) || 1;
  const score = g.checks.reduce((a, c) => a + c.score * c.weight, 0) / w;
  return { ...g, score, grade: letter(score) };
};
const oracleScore = (rows: { status: OracleRow["status"]; weight: number }[]) => {
  const tot = rows.reduce((a, r) => a + r.weight, 0);
  if (!tot) return 1;
  return 1 - rows.reduce((a, r) => a + r.weight * (r.status === "bad" ? 1 : r.status === "watch" ? 0.4 : 0), 0) / tot;
};
const depthLine = (risk: RiskRow[], sym: string) => { const c = riskCoin(sym); return c ? risk.find((r) => r.coin === c)?.liqThreshold ?? null : null; };
/** 1 at or under the line + 5 points, falling to 0 at 15 points over. */
const depthScore = (lt: number, line: number) => clamp(1 - (lt - line - 0.05) / 0.1);

const API = "https://blue-api.morpho.org/graphql";
async function gql<T>(query: string): Promise<T> {
  const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }), cache: "no-store", signal: AbortSignal.timeout(12_000) });
  const j = (await r.json()) as { data?: T };
  if (!j.data) throw new Error("Morpho API error");
  return j.data;
}

async function morphoGrades(risk: RiskRow[], oracles: OracleRow[]): Promise<Grade[]> {
  type M = { marketId: string; lltv: string; collateralAsset: { symbol: string } | null; loanAsset: { symbol: string }; state: { supplyAssetsUsd: number | null; borrowAssetsUsd: number | null; utilization: number | null } | null; badDebt: { usd: number | null } | null; realizedBadDebt: { usd: number | null } | null };
  const d = await gql<{ markets: { items: M[] } }>(`{ markets(first: 40, where: { chainId_in: [999], listed: true }, orderBy: SupplyAssetsUsd, orderDirection: Desc) { items { marketId lltv collateralAsset { symbol } loanAsset { symbol } state { supplyAssetsUsd borrowAssetsUsd utilization } badDebt { usd } realizedBadDebt { usd } } } }`);
  const ms = d.markets.items.filter((m) => m.collateralAsset && (m.state?.supplyAssetsUsd ?? 0) >= 100_000);
  // Largest borrowers per market, from all positions on HyperEVM.
  const debts = new Map<string, number[]>();
  type P = { market: { marketId: string }; state: { borrowAssetsUsd: number | null } | null };
  for (let skip = 0; skip < 3000; skip += 1000) {
    const p = await gql<{ marketPositions: { items: P[] } }>(`{ marketPositions(first: 1000, skip: ${skip}, where: { chainId_in: [999], borrowShares_gte: "1" }, orderBy: BorrowShares, orderDirection: Desc) { items { market { marketId } state { borrowAssetsUsd } } } }`).catch(() => null);
    const items = p?.marketPositions.items ?? [];
    for (const x of items) { const k = x.market.marketId.toLowerCase(); (debts.get(k) ?? debts.set(k, []).get(k)!).push(x.state?.borrowAssetsUsd ?? 0); }
    if (items.length < 1000) break;
  }
  return ms.map((m) => {
    const lltv = Number(m.lltv) / 1e18, supply = m.state?.supplyAssetsUsd ?? 0, borrow = m.state?.borrowAssetsUsd ?? 0, u = m.state?.utilization ?? 0;
    const name = `${m.collateralAsset!.symbol}/${m.loanAsset.symbol} · ${Math.round(lltv * 1000) / 10}%`;
    const checks: Check[] = [];
    const orc = oracles.find((o) => o.id === `morpho:${m.marketId}`);
    if (orc) checks.push(chk("oracle", oracleScore([{ status: orc.status, weight: 1 }]), orc.deviation == null ? "Price could not be compared with Hyperliquid." : `${(orc.deviation * 100).toFixed(2)}% from Hyperliquid.`));
    const stable = (x: string) => /USD|USDT|USDe/i.test(x);
    const corr = (riskCoin(m.collateralAsset!.symbol) && riskCoin(m.collateralAsset!.symbol) === riskCoin(m.loanAsset.symbol)) || (stable(m.collateralAsset!.symbol) && stable(m.loanAsset.symbol));
    const line = depthLine(risk, m.collateralAsset!.symbol);
    if (corr) checks.push(chk("depth", 1, "Collateral and loan move together, so price drops rarely liquidate."));
    else if (line != null) checks.push(chk("depth", depthScore(lltv, line), `Liquidates at ${pc(lltv)} LTV; Amphora's depth line is ${pc(line)}.`));
    else checks.push(chk("depth", 0.5, "Collateral has no Hyperliquid book Amphora scores."));
    const bd = (m.badDebt?.usd ?? 0) + (m.realizedBadDebt?.usd ?? 0);
    checks.push(chk("badDebt", 1 - (borrow > 0 ? bd / borrow : 0) / 0.01, bd >= 1 ? `$${Math.round(bd).toLocaleString("en-US")} of bad debt so far.` : "No bad debt recorded."));
    checks.push(chk("liquidity", (1 - u) / 0.15, `${pc(1 - u)} of supply can be withdrawn now.`));
    const ds = (debts.get(m.marketId.toLowerCase()) ?? []).sort((a, b) => b - a);
    const tot = ds.reduce((a, x) => a + x, 0);
    if (ds.length >= 3 && tot > 0) { const t5 = ds.slice(0, 5).reduce((a, x) => a + x, 0) / tot; checks.push(chk("concentration", 1 - (t5 - 0.5) / 0.45, `Five largest borrowers hold ${pc(t5)} of the debt.`)); }
    return finish({ key: `morpho:${m.marketId.toLowerCase()}`, kind: "morpho", name, href: `/morpho/${m.marketId}`, sizeUsd: supply, checks });
  });
}

async function aaveGrade(id: "hyperlend" | "hypurrfi", name: string, risk: RiskRow[], oracles: OracleRow[], bad: Awaited<ReturnType<typeof badDebt>> | null): Promise<Grade> {
  const rs = await aaveXray(id);
  const supply = rs.reduce((a, r) => a + r.supplyUsd, 0), borrow = rs.reduce((a, r) => a + r.borrowUsd, 0);
  const checks: Check[] = [];
  const bySupply = new Map(rs.map((r) => [r.asset.toLowerCase(), r.supplyUsd]));
  const orows = oracles.filter((o) => o.protocolId === id).map((o) => ({ status: o.status, weight: bySupply.get(o.assetAddress ?? "") ?? 0 }));
  const offUsd = oracles.filter((o) => o.protocolId === id && o.status === "bad").reduce((a, o) => a + (bySupply.get(o.assetAddress ?? "") ?? 0), 0);
  checks.push(chk("oracle", oracleScore(orows), offUsd > 0 ? `Feeds off market cover ${pc(offUsd / (supply || 1))} of supply.` : "Every feed in line with Hyperliquid."));
  const coll = rs.filter((r) => r.collateral && r.liqThreshold > 0 && depthLine(risk, r.symbol) != null);
  const cw = coll.reduce((a, r) => a + r.supplyUsd, 0);
  if (cw > 0) {
    const s = coll.reduce((a, r) => a + r.supplyUsd * depthScore(r.liqThreshold, depthLine(risk, r.symbol)!), 0) / cw;
    const over = coll.filter((r) => r.liqThreshold > depthLine(risk, r.symbol)! + 0.05).map((r) => r.symbol);
    checks.push(chk("depth", s, over.length ? `Liquidation thresholds above Amphora's depth line: ${over.join(", ")}.` : "Liquidation thresholds within Amphora's depth lines."));
  }
  const p = bad?.byProtocol.find((x) => x.protocolId === id);
  if (bad) checks.push(chk("badDebt", 1 - ((p?.shortfallUsd ?? 0) / (borrow || 1)) / 0.01, p ? `$${Math.round(p.shortfallUsd).toLocaleString("en-US")} underwater across ${p.positions} loans (index ${pc(bad.coverage)} complete).` : `None found (index ${pc(bad.coverage)} complete).`));
  const lend = rs.filter((r) => r.borrowing && r.supplyUsd > 0);
  const ls = lend.reduce((a, r) => a + r.supplyUsd, 0);
  const liquid = ls > 0 ? lend.reduce((a, r) => a + r.supplyUsd * (1 - r.utilization), 0) / ls : 1;
  checks.push(chk("liquidity", liquid / 0.15, `${pc(liquid)} of borrowable supply can be withdrawn now.`));
  return finish({ key: id, kind: "lender", name, href: `/lenders/${id}`, sizeUsd: supply, checks });
}

async function felixGrade(risk: RiskRow[], oracles: OracleRow[]): Promise<Grade> {
  const bs = await felixXray({});
  const coll = bs.reduce((a, b) => a + b.collateralUsd, 0);
  const checks: Check[] = [];
  checks.push(chk("oracle", oracleScore(oracles.filter((o) => o.protocolId === "felix").map((o) => ({ status: o.status, weight: bs.find((b) => b.coll === o.asset)?.collateralUsd ?? 1 }))), "Felix prices checked against Hyperliquid."));
  const s = bs.reduce((a, b) => { const line = depthLine(risk, b.coll === "BTC" ? "UBTC" : "HYPE"); return a + b.collateralUsd * (line == null ? 0.5 : depthScore(1 / b.mcr, line)); }, 0) / (coll || 1);
  checks.push(chk("depth", s, bs.map((b) => `${b.coll} liquidates at ${pc(1 / b.mcr)} LTV`).join(" · ")));
  const worst = bs.filter((b) => b.debtUsd > 0).map((b) => (b.tcr - b.ccr) / 0.5).reduce((a, x) => Math.min(a, x), 1);
  checks.push(chk("badDebt", worst, bs.map((b) => `${b.coll} system ratio ${pc(b.tcr)} (critical ${pc(b.ccr)})`).join(" · ")));
  return finish({ key: "felix", kind: "lender", name: "Felix", href: "/lenders/felix", sizeUsd: coll, checks });
}

/**
 * A vault inherits the grades of the markets it lends to, weighted by allocation (idle cash counts as safe; markets
 * too small to grade count as 60), plus its own withdrawal check.
 */
async function vaultGrades(markets: Grade[]): Promise<Grade[]> {
  const byId = new Map(markets.map((g) => [g.key.slice("morpho:".length).toLowerCase(), g.score]));
  const vs = (await morphoVaults()).filter((v) => v.tvlUsd >= 100_000 && v.alloc?.length);
  return vs.map((v) => {
    const alloc = v.alloc ?? [];
    const tot = alloc.reduce((a, x) => a + x.usd, 0) || 1;
    const graded = alloc.reduce((a, x) => a + x.usd * (x.collateral === "idle" ? 1 : byId.get(x.marketId.toLowerCase()) ?? 0.6), 0) / tot;
    const weak = alloc.filter((x) => x.collateral !== "idle" && (byId.get(x.marketId.toLowerCase()) ?? 0.6) < 0.7 && x.usd / tot > 0.05).map((x) => x.collateral);
    const checks: Check[] = [
      { key: "depth", label: "Markets it lends to", score: clamp(graded), weight: 70, note: weak.length ? `More than 5% sits in lower-graded markets: ${[...new Set(weak)].join(", ")}.` : "Lends to well-graded markets." },
      chk("liquidity", (v.liquidShare ?? 1) / 0.15, `${pc(v.liquidShare ?? 1)} can be withdrawn now.`)
    ];
    return finish({ key: `vault:${v.address.toLowerCase()}`, kind: "vault", name: v.name, href: `/vaults/${v.address}`, sizeUsd: v.tvlUsd, checks });
  });
}

let memo: { at: number; v: Grade[] } | null = null;
export async function grades(): Promise<Grade[]> {
  if (memo && Date.now() - memo.at < 10 * 60_000) return memo.v;
  const [risk, oracles, bad] = await Promise.all([loadRisk(14).catch(() => []), readOracles().catch(() => []), badDebt().catch(() => null)]);
  const parts = await Promise.all([
    aaveGrade("hyperlend", "HyperLend", risk, oracles, bad).catch(() => null),
    aaveGrade("hypurrfi", "HypurrFi", risk, oracles, bad).catch(() => null),
    felixGrade(risk, oracles).catch(() => null),
    morphoGrades(risk, oracles).catch(() => [] as Grade[])
  ]);
  const base = parts.flat().filter((g): g is Grade => !!g);
  const vaults = await vaultGrades(base.filter((g) => g.kind === "morpho")).catch(() => [] as Grade[]);
  const v = [...base, ...vaults];
  memo = { at: Date.now(), v };
  return v;
}

// ---- daily history --------------------------------------------------------------------------------------------
const HIST = "grades/history-v1.json";
export type GradeDay = { d: string; s: Record<string, number> };
export async function gradeHistory(): Promise<GradeDay[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try {
    const r = await get(HIST, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return [];
    return (await new Response(r.stream).json()) as GradeDay[];
  } catch { return []; }
}
export async function recordGrades() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const d = new Date().toISOString().slice(0, 10);
  const h = await gradeHistory();
  if (h.at(-1)?.d === d) return null;
  const g = await grades();
  if (!g.length) return null;
  const day = { d, s: Object.fromEntries(g.map((x) => [x.key, Math.round(x.score * 100)])) };
  await put(HIST, JSON.stringify([...h, day].slice(-400)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return day;
}
