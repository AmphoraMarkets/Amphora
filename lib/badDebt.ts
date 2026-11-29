import { get, put } from "@vercel/blob";
import { evm } from "./onchain";
import { AAVE_MARKETS, poolAbi } from "./aave";
import { MORPHO, morphoAbi, oracleAbi } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { readIndex, morphoPair } from "./borrowerIndex";

/**
 * Bad debt: loans whose collateral is now worth less than the debt, so liquidating them cannot repay lenders in full.
 * Read from Amphora's own borrower index (every address that ever borrowed on HyperLend, HypurrFi and Morpho since
 * the index began) with collateral valued by each lender's own oracle. The shortfall (debt − collateral) is the bad
 * debt; dust below $1 is ignored. A daily total is kept so the trend can be shown.
 */
export type Underwater = { protocol: string; protocolId: string; market: string; marketId?: string; owner: string; debtUsd: number; collateralUsd: number; shortfallUsd: number };
export type BadDebt = {
  at: number; coverage: number;
  byProtocol: { protocol: string; protocolId: string; shortfallUsd: number; positions: number; debtUsd: number }[];
  byMarket: { protocol: string; market: string; marketId?: string; shortfallUsd: number; positions: number }[];
  top: Underwater[];
};

const MIN = 1;
let memo: { at: number; v: BadDebt } | null = null;

export async function badDebt(): Promise<BadDebt> {
  if (memo && Date.now() - memo.at < 10 * 60_000) return memo.v;
  const idx = await readIndex();
  const out: Underwater[] = [];
  if (idx) {
    for (const [id, users] of Object.entries(idx.aave)) {
      const m = AAVE_MARKETS[id];
      if (!m || !users.length) continue;
      const r = await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: users.map((u) => ({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData" as const, args: [u as `0x${string}`] as const })) });
      users.forEach((u, i) => {
        if (r[i].status !== "success") return;
        const a = r[i].result as readonly bigint[];
        const coll = Number(a[0]) / 1e8, debt = Number(a[1]) / 1e8;
        if (debt - coll >= MIN) out.push({ protocol: m.name, protocolId: id, market: "multi-asset", owner: u, debtUsd: debt, collateralUsd: coll, shortfallUsd: debt - coll });
      });
    }
    const mk = new Map((await morphoMarkets().catch(() => [])).map((m) => [m.id.toLowerCase(), m]));
    const pairs = idx.morpho.map(morphoPair).filter((p) => mk.has(p.id.toLowerCase()));
    const ids = [...new Set(pairs.map((p) => p.id.toLowerCase()))];
    if (pairs.length) {
      const [pos, st, px] = await Promise.all([
        evm.multicall({ allowFailure: true, batchSize: 4096, contracts: pairs.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [p.id, p.user] as const })) }),
        evm.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [id as `0x${string}`] as const })) }),
        evm.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: mk.get(id)!.params.oracle, abi: oracleAbi, functionName: "price" as const })) })
      ]);
      const state = new Map(ids.map((id, i) => [id, { s: st[i].status === "success" ? (st[i].result as readonly bigint[]) : null, p: px[i].status === "success" ? (px[i].result as bigint) : null }]));
      pairs.forEach((p, i) => {
        if (pos[i].status !== "success") return;
        const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
        const m = mk.get(p.id.toLowerCase())!, x = state.get(p.id.toLowerCase())!;
        if (!shares || !x.s || !x.p) return;
        const debt = (Number(shares) * (Number(x.s[2]) + 1)) / (Number(x.s[3]) + 1e6) / 10 ** m.loan.decimals;
        const collInLoan = (Number(coll) * Number(x.p)) / 1e36 / 10 ** m.loan.decimals;
        const lp = m.loan.priceUsd || 1;
        if ((debt - collInLoan) * lp >= MIN) out.push({ protocol: "Morpho", protocolId: "morpho", market: `${m.collateral.symbol}/${m.loan.symbol} · ${Math.round(m.lltv * 1000) / 10}%`, marketId: m.id, owner: p.user, debtUsd: debt * lp, collateralUsd: collInLoan * lp, shortfallUsd: (debt - collInLoan) * lp });
      });
    }
  }
  const byP = new Map<string, BadDebt["byProtocol"][number]>();
  const byM = new Map<string, BadDebt["byMarket"][number]>();
  for (const u of out) {
    const p = byP.get(u.protocolId) ?? { protocol: u.protocol, protocolId: u.protocolId, shortfallUsd: 0, positions: 0, debtUsd: 0 };
    p.shortfallUsd += u.shortfallUsd; p.positions++; p.debtUsd += u.debtUsd; byP.set(u.protocolId, p);
    const k = `${u.protocolId}:${u.marketId ?? u.market}`;
    const m = byM.get(k) ?? { protocol: u.protocol, market: u.market, marketId: u.marketId, shortfallUsd: 0, positions: 0 };
    m.shortfallUsd += u.shortfallUsd; m.positions++; byM.set(k, m);
  }
  const v: BadDebt = {
    at: Date.now(),
    coverage: idx ? Math.min(1, (idx.head - idx.tail) / Math.max(1, idx.head - idx.floor)) : 0,
    byProtocol: [...byP.values()].sort((a, b) => b.shortfallUsd - a.shortfallUsd),
    byMarket: [...byM.values()].sort((a, b) => b.shortfallUsd - a.shortfallUsd),
    top: out.sort((a, b) => b.shortfallUsd - a.shortfallUsd).slice(0, 20)
  };
  memo = { at: Date.now(), v };
  return v;
}

// ---- daily trend ----------------------------------------------------------------------------------------------
const HIST = "bad-debt/history-v1.json";
export type BadDebtDay = { d: string; total: number; byProtocol: Record<string, number> };

export async function badDebtHistory(): Promise<BadDebtDay[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try {
    const r = await get(HIST, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return [];
    return (await new Response(r.stream).json()) as BadDebtDay[];
  } catch { return []; }
}

/** Once per UTC day (from the 30-minute schedule): append today's totals. */
export async function recordBadDebt() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const d = new Date().toISOString().slice(0, 10);
  const h = await badDebtHistory();
  if (h.at(-1)?.d === d) return null;
  const b = await badDebt();
  const day: BadDebtDay = { d, total: b.byProtocol.reduce((a, p) => a + p.shortfallUsd, 0), byProtocol: Object.fromEntries(b.byProtocol.map((p) => [p.protocolId, Math.round(p.shortfallUsd)])) };
  await put(HIST, JSON.stringify([...h, day].slice(-400)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return day;
}
