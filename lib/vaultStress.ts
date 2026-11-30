import { morphoVaults, morphoMarkets } from "./morphoApi";
import { cascade } from "./cascade";
import { riskCoin } from "./vaultFlags";

/**
 * Vault stress test: what a Morpho vault's depositors would lose if a coin fell by 20%, 40% or 60%. For every market
 * the vault lends to, each borrower is replayed (Morpho's positions): loans pushed past the LLTV are liquidated, and
 * their collateral is sold with slippage that grows when lenders' combined selling outruns the Hyperliquid book
 * (Amphora's liquidation map). Debt the sale cannot cover is bad debt, shared by that market's suppliers in
 * proportion to supply; the vault's loss is its share. Collateral that moves with the loan (kHYPE against HYPE)
 * and dollar collateral are not hit.
 */
export const COINS = ["HYPE", "BTC", "ETH"] as const;
export const SHOCKS = [0.2, 0.4, 0.6] as const;
export type StressCell = { coin: string; drop: number; lossUsd: number; lossPct: number; markets: { market: string; lossUsd: number }[] };
export type VaultStress = { vault: string; name: string; tvlUsd: number; cells: StressCell[]; exposure: Record<string, number> };

type P = { state: { borrowAssetsUsd: number | null; collateralUsd: number | null } | null };
const posMemo = new Map<string, { at: number; v: { debt: number; coll: number }[] }>();
async function positions(marketId: string) {
  const m = posMemo.get(marketId);
  if (m && Date.now() - m.at < 15 * 60_000) return m.v;
  const r = await fetch("https://blue-api.morpho.org/graphql", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({ query: `{ marketPositions(first: 1000, where: { chainId_in: [999], marketUniqueKey_in: ["${marketId}"], borrowShares_gte: "1" }) { items { state { borrowAssetsUsd collateralUsd } } } }` }) });
  const items = ((await r.json()) as { data?: { marketPositions: { items: P[] } } }).data?.marketPositions.items ?? [];
  const v = items.map((p) => ({ debt: p.state?.borrowAssetsUsd ?? 0, coll: p.state?.collateralUsd ?? 0 })).filter((p) => p.debt > 1);
  posMemo.set(marketId, { at: Date.now(), v });
  return v;
}

/** Sale slippage at a given fall: 2% while selling fits the bid depth within 5%, rising with how far it overshoots. */
function slippage(sold: number, bid5: number) {
  if (!bid5) return 0.1;
  const r = sold / bid5;
  return r <= 1 ? 0.02 : Math.min(0.35, 0.05 + 0.05 * (r - 1));
}

export async function vaultStress(address: string): Promise<VaultStress | null> {
  const [vs, mk, cz] = await Promise.all([morphoVaults(), morphoMarkets(), cascade().catch(() => null)]);
  const v = vs.find((x) => x.address.toLowerCase() === address.toLowerCase());
  if (!v) return null;
  const byId = new Map(mk.map((m) => [m.id.toLowerCase(), m]));
  const alloc = (v.alloc ?? []).filter((a) => a.collateral !== "idle" && a.usd > 1);
  const exposure: Record<string, number> = {};
  const data = await Promise.all(alloc.map(async (a) => {
    const m = byId.get(a.marketId.toLowerCase());
    const coin = m ? riskCoin(m.collateral.symbol) : null;
    const loanCoin = m ? riskCoin(m.loan.symbol) : null;
    if (coin && coin !== loanCoin) exposure[coin] = (exposure[coin] ?? 0) + a.usd;
    return { a, m, coin: coin !== loanCoin ? coin : null, pos: coin && coin !== loanCoin ? await positions(a.marketId).catch(() => []) : [] };
  }));
  const cells: StressCell[] = [];
  for (const coin of COINS) for (const drop of SHOCKS) {
    const c = cz?.coins.find((x) => x.coin === coin);
    const step = c?.steps.find((s) => s.drop >= drop - 1e-9) ?? c?.steps.at(-1);
    const s = slippage(step?.soldUsd ?? 0, c?.bidDepth5 ?? 0);
    const markets: StressCell["markets"] = [];
    let loss = 0;
    for (const d of data) {
      if (d.coin !== coin || !d.m) continue;
      const lltv = d.m.lltv;
      let bad = 0;
      for (const p of d.pos) {
        const after = p.coll * (1 - drop);
        if (p.debt > after * lltv) bad += Math.max(0, p.debt - after * (1 - s));
      }
      // Market supply = borrowed / utilization (Morpho reports utilization per allocation).
      const borrowed = d.pos.reduce((x, p) => x + p.debt, 0);
      const marketSupply = d.a.utilization > 0 ? borrowed / d.a.utilization : borrowed;
      const share = marketSupply > 0 ? Math.min(1, d.a.usd / marketSupply) : 0;
      const l = bad * share;
      if (l > 0.5) markets.push({ market: `${d.m.collateral.symbol}/${d.m.loan.symbol} · ${Math.round(lltv * 1000) / 10}%`, lossUsd: l });
      loss += l;
    }
    cells.push({ coin, drop, lossUsd: loss, lossPct: v.tvlUsd > 0 ? loss / v.tvlUsd : 0, markets: markets.sort((x, y) => y.lossUsd - x.lossUsd) });
  }
  return { vault: v.address, name: v.name, tvlUsd: v.tvlUsd, cells, exposure };
}
