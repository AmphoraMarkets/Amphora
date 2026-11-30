import { LIQUIDATOR } from "./liquidator";
import { PRE_LIQUIDATOR } from "./keeper";

/**
 * Liquidator analytics for Morpho on HyperEVM: who liquidates, how much debt they repaid, the bonus they kept
 * (collateral seized minus debt repaid, at today's prices) and which liquidations left bad debt behind.
 */
export type LiqTx = { tx: string; time: number; borrower: string; liquidator: string; market: string; marketId: string; lltv: number; repaidUsd: number; seizedUsd: number; bonusUsd: number; badDebtUsd: number };
export type LiquidatorRow = { address: string; label: string | null; count: number; repaidUsd: number; bonusUsd: number; markets: number; share: number; last: number };
export type LiqStats = { days: number; total: { count: number; repaidUsd: number; bonusUsd: number; badDebtUsd: number; liquidators: number }; liquidators: LiquidatorRow[]; markets: { market: string; marketId: string; count: number; repaidUsd: number; badDebtUsd: number }[]; badDebt: LiqTx[]; recent: LiqTx[] };

type T = { txHash: string; timestamp: number; user: { address: string }; market: { marketId: string; lltv: string; collateralAsset: { symbol: string; decimals: number; price: { usd: number | null } | null } | null; loanAsset: { symbol: string; decimals: number; price: { usd: number | null } | null } }; data: { liquidator?: string; repaidAssets?: number | string; seizedAssets?: number | string; badDebtAssets?: number | string } };

let memo: { at: number; key: number; v: LiqStats } | null = null;
export async function liquidatorStats(days = 30): Promise<LiqStats> {
  if (memo && memo.key === days && Date.now() - memo.at < 10 * 60_000) return memo.v;
  const since = Math.floor(Date.now() / 1000) - days * 86_400;
  const txs: LiqTx[] = [];
  for (let skip = 0; skip < 5000; skip += 1000) {
    const r = await fetch("https://blue-api.morpho.org/graphql", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ query: `{ marketTransactions(first: 1000, skip: ${skip}, where: { chainId_in: [999], type_in: [Liquidation], timestamp_gte: ${since} }, orderBy: Timestamp, orderDirection: Desc) { items { txHash timestamp user { address } market { marketId lltv collateralAsset { symbol decimals price { usd } } loanAsset { symbol decimals price { usd } } } data { ... on MarketTransactionLiquidationData { liquidator repaidAssets seizedAssets badDebtAssets } } } } }` }) });
    const items = ((await r.json()) as { data?: { marketTransactions: { items: T[] } } }).data?.marketTransactions.items ?? [];
    for (const t of items) {
      const c = t.market.collateralAsset, l = t.market.loanAsset;
      if (!c || !t.data.liquidator) continue;
      const lp = l.price?.usd ?? 1, cp = c.price?.usd ?? 0;
      const repaid = (Number(t.data.repaidAssets ?? 0) / 10 ** l.decimals) * lp, seized = (Number(t.data.seizedAssets ?? 0) / 10 ** c.decimals) * cp;
      txs.push({ tx: t.txHash, time: t.timestamp * 1000, borrower: t.user.address, liquidator: t.data.liquidator, market: `${c.symbol}/${l.symbol} · ${Math.round((Number(t.market.lltv) / 1e18) * 1000) / 10}%`, marketId: t.market.marketId, lltv: Number(t.market.lltv) / 1e18, repaidUsd: repaid, seizedUsd: seized, bonusUsd: cp > 0 ? seized - repaid : 0, badDebtUsd: (Number(t.data.badDebtAssets ?? 0) / 10 ** l.decimals) * lp });
    }
    if (items.length < 1000) break;
  }
  const labels: Record<string, string> = {};
  if (LIQUIDATOR) labels[LIQUIDATOR.toLowerCase()] = "Amphora";
  if (PRE_LIQUIDATOR) labels[PRE_LIQUIDATOR.toLowerCase()] = "Amphora (soft)";
  const totalRepaid = txs.reduce((a, t) => a + t.repaidUsd, 0) || 1;
  const by = new Map<string, LiqTx[]>();
  for (const t of txs) by.set(t.liquidator.toLowerCase(), [...(by.get(t.liquidator.toLowerCase()) ?? []), t]);
  const liquidators = [...by.entries()].map(([a, xs]) => ({ address: xs[0].liquidator, label: labels[a] ?? null, count: xs.length, repaidUsd: xs.reduce((s, x) => s + x.repaidUsd, 0), bonusUsd: xs.reduce((s, x) => s + x.bonusUsd, 0), markets: new Set(xs.map((x) => x.marketId)).size, share: xs.reduce((s, x) => s + x.repaidUsd, 0) / totalRepaid, last: Math.max(...xs.map((x) => x.time)) })).sort((a, b) => b.repaidUsd - a.repaidUsd);
  const bm = new Map<string, LiqTx[]>();
  for (const t of txs) bm.set(t.marketId, [...(bm.get(t.marketId) ?? []), t]);
  const markets = [...bm.values()].map((xs) => ({ market: xs[0].market, marketId: xs[0].marketId, count: xs.length, repaidUsd: xs.reduce((s, x) => s + x.repaidUsd, 0), badDebtUsd: xs.reduce((s, x) => s + x.badDebtUsd, 0) })).sort((a, b) => b.repaidUsd - a.repaidUsd);
  const v: LiqStats = {
    days,
    total: { count: txs.length, repaidUsd: txs.reduce((a, t) => a + t.repaidUsd, 0), bonusUsd: txs.reduce((a, t) => a + t.bonusUsd, 0), badDebtUsd: txs.reduce((a, t) => a + t.badDebtUsd, 0), liquidators: by.size },
    liquidators, markets: markets.slice(0, 15),
    badDebt: txs.filter((t) => t.badDebtUsd >= 1).sort((a, b) => b.badDebtUsd - a.badDebtUsd).slice(0, 15),
    recent: txs.slice(0, 15)
  };
  memo = { at: Date.now(), key: days, v };
  return v;
}
