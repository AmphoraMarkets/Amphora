import { formatUnits, parseAbi } from "viem";
import { evm } from "./onchain";
import { FELIX, felixPrice, borrowerOpsAbi, troveManagerAbi, type FelixBranch } from "./felix";
import { AAVE_MARKETS, PORTFOLIO_TOKENS, poolAbi, priceOf } from "./aave";
import { MORPHO, morphoAbi, oracleAbi } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { morphoPair, readIndex } from "./borrowerIndex";

/**
 * Liquidation radar: sizeable loans close to liquidation on Morpho (via Morpho's API) and Felix (every trove read
 * on-chain), plus recent Morpho liquidations. Public data only; addresses are shortened in the UI.
 */
export type AtRisk = { protocol: "Morpho" | "Felix" | "HyperLend" | "HypurrFi"; market: string; owner: string; healthFactor: number; debtUsd: number; collateralUsd: number; dropToLiq: number; link: string };
export type Liquidation = { protocol: string; market: string; borrower: string; repaidUsd: number; time: number; tx: string };

const API = "https://blue-api.morpho.org/graphql";
const MIN_DEBT = 5_000, MAX_HF = 1.2;
let memo: { at: number; v: { atRisk: AtRisk[]; liquidations: Liquidation[]; coverage: { indexed: boolean; backfill: number } } } | null = null;

async function gql<T>(query: string): Promise<T> {
  const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(9000), cache: "no-store" });
  const j = (await r.json()) as { data?: T; errors?: { message: string }[] };
  if (!j.data) throw new Error(j.errors?.[0]?.message ?? "Morpho API error");
  return j.data;
}

async function morphoAtRisk(): Promise<AtRisk[]> {
  type P = { healthFactor: number; priceVariationToLiquidationPrice: number | null; user: { address: string }; state: { borrowAssetsUsd: number | null; collateralUsd: number | null }; market: { marketId: string; listed: boolean; collateralAsset: { symbol: string } | null; loanAsset: { symbol: string } } };
  const d = await gql<{ marketPositions: { items: P[] } }>(`{ marketPositions(first: 200, where: { chainId_in: [999], healthFactor_gte: 1, healthFactor_lte: ${MAX_HF} }, orderBy: HealthFactor, orderDirection: Asc) { items { healthFactor priceVariationToLiquidationPrice user { address } state { borrowAssetsUsd collateralUsd } market { marketId listed collateralAsset { symbol } loanAsset { symbol } } } } }`);
  return d.marketPositions.items
    .filter((p) => p.market.listed && (p.state.borrowAssetsUsd ?? 0) >= MIN_DEBT && p.market.collateralAsset)
    .map((p) => ({ protocol: "Morpho" as const, market: `${p.market.collateralAsset!.symbol}/${p.market.loanAsset.symbol}`, owner: p.user.address, healthFactor: p.healthFactor, debtUsd: p.state.borrowAssetsUsd ?? 0, collateralUsd: p.state.collateralUsd ?? 0, dropToLiq: Math.abs(p.priceVariationToLiquidationPrice ?? 1 - 1 / p.healthFactor), link: `https://app.morpho.org/hyperevm/market/${p.market.marketId}` }));
}

const tmIds = parseAbi(["function getTroveIdsCount() view returns (uint256)", "function getTroveFromTroveIdsArray(uint256 index) view returns (uint256)"]);
const nftOwner = parseAbi(["function ownerOf(uint256 id) view returns (address)"]);

async function felixAtRisk(): Promise<AtRisk[]> {
  const out: AtRisk[] = [];
  await Promise.all((Object.entries(FELIX.branches) as [FelixBranch, (typeof FELIX.branches)[FelixBranch]][]).map(async ([branch, b]) => {
    const [count, price, mcr] = await Promise.all([
      evm.readContract({ address: b.tm, abi: tmIds, functionName: "getTroveIdsCount" }),
      felixPrice(evm as never, b.price),
      evm.readContract({ address: b.bo, abi: borrowerOpsAbi, functionName: "MCR" })
    ]);
    const n = Number(count > 500n ? 500n : count);
    const ids = await evm.multicall({ allowFailure: false, contracts: Array.from({ length: n }, (_, i) => ({ address: b.tm, abi: tmIds, functionName: "getTroveFromTroveIdsArray" as const, args: [BigInt(i)] as const })) });
    const data = await evm.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: b.tm, abi: troveManagerAbi, functionName: "getLatestTroveData" as const, args: [id] as const })) });
    const px = Number(formatUnits(price, 18)), m = Number(formatUnits(mcr, 18));
    const risky = ids.map((id, i) => ({ id, d: data[i].status === "success" ? data[i].result : null }))
      .filter((x) => x.d && Number(formatUnits(x.d.entireDebt, 18)) >= MIN_DEBT)
      .map((x) => { const coll = Number(formatUnits(x.d!.entireColl, 18)), debt = Number(formatUnits(x.d!.entireDebt, 18)); return { id: x.id, coll, debt, hf: (coll * px) / debt / m }; })
      .filter((x) => x.hf <= MAX_HF);
    const owners = await evm.multicall({ allowFailure: true, contracts: risky.map((x) => ({ address: b.nft, abi: nftOwner, functionName: "ownerOf" as const, args: [x.id] as const })) });
    risky.forEach((x, i) => out.push({ protocol: "Felix", market: `${branch} → feUSD`, owner: owners[i].status === "success" ? owners[i].result : "", healthFactor: x.hf, debtUsd: x.debt, collateralUsd: x.coll * px, dropToLiq: 1 - 1 / x.hf, link: "https://www.usefelix.xyz" }));
  }));
  return out;
}

async function morphoLiquidations(): Promise<Liquidation[]> {
  type T = { txHash: string; timestamp: number; user: { address: string }; market: { collateralAsset: { symbol: string } | null; loanAsset: { symbol: string; decimals: number; price: { usd: number | null } | null }; listed: boolean }; data: { repaidAssets?: string | number } };
  const d = await gql<{ marketTransactions: { items: T[] } }>(`{ marketTransactions(first: 40, where: { chainId_in: [999], type_in: [Liquidation] }, orderBy: Timestamp, orderDirection: Desc) { items { txHash timestamp user { address } market { listed collateralAsset { symbol } loanAsset { symbol decimals price { usd } } } data { ... on MarketTransactionLiquidationData { repaidAssets } } } } }`);
  return d.marketTransactions.items
    .filter((t) => t.market.collateralAsset)
    .map((t) => ({ protocol: "Morpho" as const, market: `${t.market.collateralAsset!.symbol}/${t.market.loanAsset.symbol}`, borrower: t.user.address, repaidUsd: (Number(t.data.repaidAssets ?? 0) / 10 ** t.market.loanAsset.decimals) * (t.market.loanAsset.price?.usd ?? 1), time: t.timestamp * 1000, tx: t.txHash }))
    .filter((l) => l.repaidUsd >= 100)
    .slice(0, 20);
}

async function mids(): Promise<Record<string, number>> {
  try {
    const j = (await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" }).then((r) => r.json())) as Record<string, string>;
    return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Number(v)]));
  } catch { return {}; }
}

/** HyperLend / HypurrFi borrowers from Amphora's event index, health read on-chain. */
async function aaveAtRisk(idx: Awaited<ReturnType<typeof readIndex>>): Promise<AtRisk[]> {
  if (!idx) return [];
  const out: AtRisk[] = [];
  for (const [id, users] of Object.entries(idx.aave)) {
    const m = AAVE_MARKETS[id];
    if (!m || !users.length) continue;
    const r = await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: users.map((u) => ({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData" as const, args: [u as `0x${string}`] as const })) });
    users.forEach((u, i) => {
      if (r[i].status !== "success") return;
      const a = r[i].result as readonly bigint[];
      const debt = Number(a[1]) / 1e8, coll = Number(a[0]) / 1e8, hf = Number(a[5]) / 1e18;
      if (debt < MIN_DEBT || hf > MAX_HF || hf < 0.5) return;
      out.push({ protocol: m.name as AtRisk["protocol"], market: "multi-asset", owner: u, healthFactor: hf, debtUsd: debt, collateralUsd: coll, dropToLiq: 1 - 1 / hf, link: id === "hyperlend" ? "https://app.hyperlend.finance" : "https://app.hypurr.fi" });
    });
  }
  return out;
}

/** Morpho borrowers from the index, health computed from Morpho's own oracle and LLTV. */
async function morphoIndexed(idx: Awaited<ReturnType<typeof readIndex>>): Promise<AtRisk[]> {
  if (!idx?.morpho.length) return [];
  const mk = new Map((await morphoMarkets()).map((m) => [m.id.toLowerCase(), m]));
  const pairs = idx.morpho.map(morphoPair).filter((p) => mk.has(p.id.toLowerCase()));
  const ids = [...new Set(pairs.map((p) => p.id.toLowerCase()))];
  const [pos, st, px] = await Promise.all([
    evm.multicall({ allowFailure: true, batchSize: 4096, contracts: pairs.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [p.id, p.user] as const })) }),
    evm.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [id as `0x${string}`] as const })) }),
    evm.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: mk.get(id)!.params.oracle, abi: oracleAbi, functionName: "price" as const })) })
  ]);
  const state = new Map(ids.map((id, i) => [id, { s: st[i].status === "success" ? (st[i].result as readonly bigint[]) : null, p: px[i].status === "success" ? (px[i].result as bigint) : null }]));
  const out: AtRisk[] = [];
  pairs.forEach((p, i) => {
    if (pos[i].status !== "success") return;
    const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
    const m = mk.get(p.id.toLowerCase())!, x = state.get(p.id.toLowerCase())!;
    if (!shares || !x.s || !x.p) return;
    const debtUnits = Number(shares) * (Number(x.s[2]) + 1) / (Number(x.s[3]) + 1e6);
    const debt = debtUnits / 10 ** m.loan.decimals;
    const maxBorrow = Number(coll) * Number(x.p) / 1e36 * m.lltv / 10 ** m.loan.decimals;
    const hf = debt > 0 ? maxBorrow / debt : Infinity;
    const debtUsd = debt * m.loan.priceUsd;
    if (debtUsd < MIN_DEBT || hf > MAX_HF || hf < 0.5) return;
    out.push({ protocol: "Morpho", market: `${m.collateral.symbol}/${m.loan.symbol}`, owner: p.user, healthFactor: hf, debtUsd, collateralUsd: (Number(coll) / 10 ** m.collateral.decimals) * m.collateral.priceUsd, dropToLiq: 1 - 1 / hf, link: `https://app.morpho.org/hyperevm/market/${m.id}` });
  });
  return out;
}

async function indexedLiquidations(idx: Awaited<ReturnType<typeof readIndex>>): Promise<Liquidation[]> {
  if (!idx?.liqs.length) return [];
  const [mk, m] = await Promise.all([morphoMarkets().catch(() => []), mids()]);
  const byId = new Map(mk.map((x) => [x.id.toLowerCase(), x]));
  const head = await evm.getBlockNumber();
  return idx.liqs.map((l) => {
    const when = Date.now() - Number(head - BigInt(l.block)) * 984;
    if (l.protocol === "morpho") {
      const x = byId.get(l.market.toLowerCase());
      return { protocol: "Morpho", market: x ? `${x.collateral.symbol}/${x.loan.symbol}` : "Morpho market", borrower: l.borrower, repaidUsd: x ? (Number(l.amount) / 10 ** x.loan.decimals) * x.loan.priceUsd : 0, time: when, tx: l.tx };
    }
    const debt = PORTFOLIO_TOKENS.find((t) => t.address.toLowerCase() === l.debtAsset.toLowerCase());
    const coll = PORTFOLIO_TOKENS.find((t) => t.address.toLowerCase() === l.market.toLowerCase());
    return { protocol: AAVE_MARKETS[l.protocol]?.name ?? l.protocol, market: `${coll?.symbol ?? "?"}/${debt?.symbol ?? "?"}`, borrower: l.borrower, repaidUsd: debt ? (Number(l.amount) / 10 ** debt.decimals) * priceOf(debt.symbol, m) : 0, time: when, tx: l.tx };
  }).filter((l) => l.repaidUsd >= 100);
}

export async function radar() {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.v;
  const idx = await readIndex();
  const backfilled = !!idx && idx.tail <= idx.floor;
  // Until the index has its full history, Morpho's API (retiring Jan 2027) fills the gaps.
  const [a, mi, f, li, mApi, lApi] = await Promise.all([
    aaveAtRisk(idx).catch(() => []), morphoIndexed(idx).catch(() => []), felixAtRisk().catch(() => []), indexedLiquidations(idx).catch(() => []),
    backfilled ? Promise.resolve([]) : morphoAtRisk().catch(() => []), backfilled ? Promise.resolve([]) : morphoLiquidations().catch(() => [])
  ]);
  const seen = new Set(mi.map((x) => `${x.market}:${x.owner.toLowerCase()}`));
  const morphoAll = [...mi, ...mApi.filter((x) => !seen.has(`${x.market}:${x.owner.toLowerCase()}`))];
  const liqSeen = new Set(li.map((l) => l.tx));
  const liquidations = [...li, ...lApi.filter((l) => !liqSeen.has(l.tx))].sort((x, y) => y.time - x.time).slice(0, 25);
  const v = { atRisk: [...a, ...morphoAll, ...f].sort((x, y) => x.healthFactor - y.healthFactor), liquidations, coverage: { indexed: !!idx, backfill: idx ? Math.min(1, (idx.head - idx.tail) / Math.max(1, idx.head - idx.floor)) : 0 } };
  memo = { at: Date.now(), v };
  return v;
}
