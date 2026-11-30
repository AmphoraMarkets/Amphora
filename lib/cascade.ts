import { formatUnits, parseAbi, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS, poolAbi, userReserveAbi } from "./aave";
import { FELIX, felixPrice, borrowerOpsAbi, troveManagerAbi, type FelixBranch } from "./felix";
import { aaveXray } from "./lenderXray";
import { readIndex } from "./borrowerIndex";
import { riskCoin } from "./vaultFlags";
import { loadRisk } from "./riskdata";

/**
 * Liquidation map: for HYPE, BTC and ETH, how much collateral lenders on HyperEVM would have to sell if that coin
 * fell by 5%, 10%, 20%... (everything else flat), next to how much the Hyperliquid order book can absorb.
 *  - Morpho: every position from Morpho's API (price move to liquidation per position).
 *  - Felix: every trove, read on-chain.
 *  - HyperLend / HypurrFi: borrowers in Amphora's event index, per-asset collateral read on-chain.
 * "Sold" is an estimate of collateral seized at the first liquidation: Aave forks close up to half the debt plus the
 * bonus, Morpho and Felix the whole position. Debt is assumed not to move with the coin.
 */
export const COINS = ["HYPE", "BTC", "ETH"] as const;
export type Coin = (typeof COINS)[number];
export const DROPS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5] as const;

type Hit = { coin: Coin; drop: number; soldUsd: number; protocol: string };
export type CascadeCoin = {
  coin: Coin; mid: number; bidDepth2: number; bidDepth5: number;
  steps: { drop: number; price: number; soldUsd: number; byProtocol: Record<string, number>; positions: number }[];
  firstOverDepth: number | null;
};
export type Cascade = { at: number; aaveCoverage: number; coins: CascadeCoin[] };

const API = "https://blue-api.morpho.org/graphql";
const MIN_DEBT = 500;

async function morphoHits(): Promise<Hit[]> {
  type P = { priceVariationToLiquidationPrice: number | null; state: { borrowAssetsUsd: number | null; collateralUsd: number | null } | null; market: { lltv: string; collateralAsset: { symbol: string } | null; loanAsset: { symbol: string }; listed: boolean } };
  const out: Hit[] = [];
  for (let skip = 0; skip < 3000; skip += 1000) {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ query: `{ marketPositions(first: 1000, skip: ${skip}, where: { chainId_in: [999], borrowShares_gte: "1" }, orderBy: BorrowShares, orderDirection: Desc) { items { priceVariationToLiquidationPrice state { borrowAssetsUsd collateralUsd } market { lltv listed collateralAsset { symbol } loanAsset { symbol } } } } }` }) });
    const j = (await r.json()) as { data?: { marketPositions: { items: P[] } } };
    const items = j.data?.marketPositions.items ?? [];
    for (const p of items) {
      const coin = p.market.collateralAsset ? (riskCoin(p.market.collateralAsset.symbol) as Coin | null) : null;
      const debt = p.state?.borrowAssetsUsd ?? 0, coll = p.state?.collateralUsd ?? 0;
      if (!coin || !COINS.includes(coin) || riskCoin(p.market.loanAsset.symbol) === coin || debt < MIN_DEBT || p.priceVariationToLiquidationPrice == null) continue;
      const drop = -p.priceVariationToLiquidationPrice;
      if (drop <= 0 || drop > 0.6) continue;
      out.push({ coin, drop, soldUsd: Math.min(coll * (1 - drop), debt * 1.05), protocol: "Morpho" });
    }
    if (items.length < 1000) break;
  }
  return out;
}

const tmIds = parseAbi(["function getTroveIdsCount() view returns (uint256)", "function getTroveFromTroveIdsArray(uint256 index) view returns (uint256)"]);
async function felixHits(): Promise<Hit[]> {
  const out: Hit[] = [];
  await Promise.all((Object.entries(FELIX.branches) as [FelixBranch, (typeof FELIX.branches)[FelixBranch]][]).map(async ([branch, b]) => {
    const coin: Coin = branch === "BTC" ? "BTC" : "HYPE";
    const [count, price, mcr] = await Promise.all([
      evm.readContract({ address: b.tm, abi: tmIds, functionName: "getTroveIdsCount" }),
      felixPrice(evm as never, b.price),
      evm.readContract({ address: b.bo, abi: borrowerOpsAbi, functionName: "MCR" })
    ]);
    const n = Number(count > 3000n ? 3000n : count);
    const ids = await evm.multicall({ allowFailure: false, batchSize: 4096, contracts: Array.from({ length: n }, (_, i) => ({ address: b.tm, abi: tmIds, functionName: "getTroveFromTroveIdsArray" as const, args: [BigInt(i)] as const })) });
    const data = await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: ids.map((id) => ({ address: b.tm, abi: troveManagerAbi, functionName: "getLatestTroveData" as const, args: [id] as const })) });
    const px = Number(formatUnits(price, 18)), m = Number(formatUnits(mcr, 18));
    data.forEach((d) => {
      if (d.status !== "success") return;
      const coll = Number(formatUnits(d.result.entireColl, 18)), debt = Number(formatUnits(d.result.entireDebt, 18));
      if (debt < MIN_DEBT) return;
      const drop = 1 - (m * debt) / (coll * px);
      if (drop > 0 && drop <= 0.6) out.push({ coin, drop, soldUsd: coll * px * (1 - drop), protocol: "Felix" });
    });
  }));
  return out;
}

const decAbi = parseAbi(["function decimals() view returns (uint8)"]);
async function aaveHits(): Promise<{ hits: Hit[]; coverage: number }> {
  const idx = await readIndex().catch(() => null);
  if (!idx) return { hits: [], coverage: 0 };
  const out: Hit[] = [];
  for (const [id, users] of Object.entries(idx.aave)) {
    const m = AAVE_MARKETS[id];
    if (!m || !users.length || (id !== "hyperlend" && id !== "hypurrfi")) continue;
    const reserves = (await aaveXray(id).catch(() => [])).filter((r) => r.collateral && COINS.includes(riskCoin(r.symbol) as Coin));
    const acct = await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: users.map((u) => ({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData" as const, args: [u as Address] as const })) });
    const live = users.map((u, i) => ({ u: u as Address, a: acct[i].status === "success" ? (acct[i].result as readonly bigint[]) : null }))
      .filter((x) => x.a && Number(x.a[1]) / 1e8 >= MIN_DEBT && Number(x.a[5]) / 1e18 >= 1);
    if (!live.length || !reserves.length) continue;
    const decs = await evm.multicall({ allowFailure: true, contracts: reserves.map((r) => ({ address: r.asset, abi: decAbi, functionName: "decimals" as const })) });
    const calls = live.flatMap((x) => reserves.map((r) => ({ address: m.dataProvider, abi: userReserveAbi, functionName: "getUserReserveData" as const, args: [r.asset, x.u] as const })));
    const bal = await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: calls });
    live.forEach((x, i) => {
      const coll = Number(x.a![0]) / 1e8, debt = Number(x.a![1]) / 1e8, lt = Number(x.a![3]) / 1e4;
      const S = coll * lt;
      const byCoin = new Map<Coin, { v: number; c: number; bonus: number }>();
      reserves.forEach((r, j) => {
        const b = bal[i * reserves.length + j];
        if (b.status !== "success" || !b.result[8]) return;
        const d = decs[j].status === "success" ? Number(decs[j].result) : 18;
        const usd = (Number(b.result[0]) / 10 ** d) * r.priceUsd;
        if (usd < 1) return;
        const coin = riskCoin(r.symbol) as Coin;
        const e = byCoin.get(coin) ?? { v: 0, c: 0, bonus: 0 };
        e.v += usd * r.liqThreshold; e.c += usd; e.bonus = Math.max(e.bonus, r.liqBonus); byCoin.set(coin, e);
      });
      for (const [coin, e] of byCoin) {
        const drop = (S - debt) / e.v;
        if (drop > 0 && drop <= 0.6) out.push({ coin, drop, soldUsd: Math.min(e.c * (1 - drop), 0.5 * debt * (1 + e.bonus)), protocol: m.name });
      }
    });
  }
  return { hits: out, coverage: Math.min(1, (idx.head - idx.tail) / Math.max(1, idx.head - idx.floor)) };
}

let memo: { at: number; v: Cascade } | null = null;

export async function cascade(): Promise<Cascade> {
  if (memo && Date.now() - memo.at < 10 * 60_000) return memo.v;
  const [mo, fe, aa, risk] = await Promise.all([
    morphoHits().catch(() => [] as Hit[]),
    felixHits().catch(() => [] as Hit[]),
    aaveHits().catch(() => ({ hits: [] as Hit[], coverage: 0 })),
    loadRisk(14).catch(() => [])
  ]);
  const hits = [...mo, ...fe, ...aa.hits];
  const coins = COINS.map((coin): CascadeCoin => {
    const row = risk.find((r) => r.coin === coin);
    const mid = row?.mid ?? 0;
    const bid = (band: number) => row?.depth.find((d) => d.band === band)?.bidUsd ?? 0;
    const mine = hits.filter((h) => h.coin === coin);
    const steps = DROPS.map((drop) => {
      const inn = mine.filter((h) => h.drop <= drop);
      const byProtocol: Record<string, number> = {};
      for (const h of inn) byProtocol[h.protocol] = (byProtocol[h.protocol] ?? 0) + h.soldUsd;
      return { drop, price: mid * (1 - drop), soldUsd: inn.reduce((a, h) => a + h.soldUsd, 0), byProtocol, positions: inn.length };
    });
    const d5 = bid(0.05);
    return { coin, mid, bidDepth2: bid(0.02), bidDepth5: d5, steps, firstOverDepth: d5 > 0 ? (steps.find((s) => s.soldUsd > d5)?.drop ?? null) : null };
  });
  const v = { at: Date.now(), aaveCoverage: aa.coverage, coins };
  memo = { at: Date.now(), v };
  return v;
}
