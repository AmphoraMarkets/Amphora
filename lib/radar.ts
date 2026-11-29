import { formatUnits, parseAbi } from "viem";
import { evm } from "./onchain";
import { FELIX, felixPrice, borrowerOpsAbi, troveManagerAbi, type FelixBranch } from "./felix";

/**
 * Liquidation radar: sizeable loans close to liquidation on Morpho (via Morpho's API) and Felix (every trove read
 * on-chain), plus recent Morpho liquidations. Public data only; addresses are shortened in the UI.
 */
export type AtRisk = { protocol: "Morpho" | "Felix"; market: string; owner: string; healthFactor: number; debtUsd: number; collateralUsd: number; dropToLiq: number; link: string };
export type Liquidation = { protocol: "Morpho"; market: string; borrower: string; repaidUsd: number; time: number; tx: string };

const API = "https://blue-api.morpho.org/graphql";
const MIN_DEBT = 5_000, MAX_HF = 1.2;
let memo: { at: number; v: { atRisk: AtRisk[]; liquidations: Liquidation[] } } | null = null;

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

export async function radar() {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.v;
  const [m, f, l] = await Promise.all([morphoAtRisk().catch(() => []), felixAtRisk().catch(() => []), morphoLiquidations().catch(() => [])]);
  const v = { atRisk: [...m, ...f].sort((a, b) => a.healthFactor - b.healthFactor), liquidations: l };
  memo = { at: Date.now(), v };
  return v;
}
