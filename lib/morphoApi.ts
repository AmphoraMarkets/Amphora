import type { Address, Hex } from "viem";
import { parseAbi } from "viem";
import { MORPHO, morphoAbi, oracleAbi, sharesToAssets, toParams, vaultAbi, type MorphoMarket, type MorphoPosition, type MorphoToken, type MorphoVault, type VaultPosition } from "./morpho";
import { evm } from "./onchain";
import { loadLenderData } from "./rates";
import snapshot from "./morphoSnapshot.json";

/**
 * Morpho on HyperEVM. Market and vault lists come from Morpho's GraphQL API when it answers (it is scheduled to
 * retire in Jan 2027), else from a bundled snapshot. Rates, liquidity and positions are always read on-chain.
 */
const API = "https://blue-api.morpho.org/graphql";
const TTL = 5 * 60_000;
const YEAR = 365 * 24 * 3600;
const irmAbi = parseAbi([
  "function borrowRateView((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams, (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee) market) view returns (uint256)"
]);

type T = { symbol: string; address: Address; decimals: number };
type MetaMarket = { id: Hex; lltv: string; irm: Address; oracle: Address; loan: T; collateral: T };
type MetaVault = { address: Address; symbol: string; name: string; curator: string; asset: T; apy?: number };

async function gql<R>(query: string): Promise<R | null> {
  try {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }), cache: "no-store", signal: AbortSignal.timeout(8000) });
    const j = (await res.json()) as { data?: R };
    return j.data ?? null;
  } catch { return null; }
}

let midsMemo: { at: number; v: Record<string, number> } | null = null;
async function mids() {
  if (midsMemo && Date.now() - midsMemo.at < 60_000) return midsMemo.v;
  try {
    const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" });
    const j = (await r.json()) as Record<string, string>;
    midsMemo = { at: Date.now(), v: Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Number(v)])) };
  } catch { midsMemo = { at: Date.now(), v: midsMemo?.v ?? {} }; }
  return midsMemo.v;
}
function usdPrice(symbol: string, m: Record<string, number>) {
  const s = symbol.toUpperCase();
  if (/USD/.test(s)) return 1;
  if (/HYPE/.test(s)) return m.HYPE ?? 0;
  if (/BTC/.test(s)) return m.BTC ?? 0;
  if (/ETH/.test(s)) return m.ETH ?? 0;
  return m[s] ?? 0;
}
const withPx = (t: T, m: Record<string, number>): MorphoToken => ({ ...t, priceUsd: usdPrice(t.symbol, m) });

let metaMemo: { at: number; markets: MetaMarket[]; vaults: MetaVault[] } | null = null;
async function meta() {
  if (metaMemo && Date.now() - metaMemo.at < 30 * 60_000) return metaMemo;
  const markets = new Map<string, MetaMarket>((snapshot.markets as MetaMarket[]).map((m) => [m.id, m]));
  const vaults = new Map<string, MetaVault>((snapshot.vaults as MetaVault[]).map((v) => [v.address.toLowerCase(), v]));
  const d = await gql<{
    markets: { items: { marketId: Hex; lltv: string; irmAddress: Address; oracle: { address: Address } | null; loanAsset: T; collateralAsset: T | null; state: { supplyAssetsUsd: number | null } }[] };
    vaults: { items: { address: Address; symbol: string; name: string; listed: boolean; asset: T; state: { netApy: number | null; totalAssetsUsd: number | null; curator: string | null } }[] };
    vaultV2s: { items: { address: Address; symbol: string; name: string; listed: boolean; asset: T; netApy: number | null; totalAssetsUsd: number | null }[] } | null;
  }>(`{ markets(first: 60, where: { chainId_in: [999], listed: true }, orderBy: SupplyAssetsUsd, orderDirection: Desc) { items { marketId lltv irmAddress oracle { address } loanAsset { symbol address decimals } collateralAsset { symbol address decimals } state { supplyAssetsUsd } } }
      vaults(first: 30, where: { chainId_in: [999] }, orderBy: TotalAssetsUsd, orderDirection: Desc) { items { address symbol name listed asset { symbol address decimals } state { netApy totalAssetsUsd curator } } }
      vaultV2s(first: 60, where: { chainId_in: [999] }) { items { address symbol name listed asset { symbol address decimals } netApy totalAssetsUsd } } }`);
  if (d) {
    for (const m of d.markets.items) {
      if (!m.collateralAsset || !m.oracle || BigInt(m.lltv) === 0n || (m.state.supplyAssetsUsd ?? 0) < 20_000) continue;
      markets.set(m.marketId, { id: m.marketId, lltv: m.lltv, irm: m.irmAddress, oracle: m.oracle.address, loan: m.loanAsset, collateral: m.collateralAsset });
    }
    for (const v of d.vaults.items) {
      if (!v.listed || (v.state.totalAssetsUsd ?? 0) < 100_000) continue;
      vaults.set(v.address.toLowerCase(), { address: v.address, symbol: v.symbol, name: v.name, curator: v.state.curator ?? "", asset: v.asset, apy: v.state.netApy != null && v.state.netApy < 1 ? v.state.netApy * 100 : undefined });
    }
    // Morpho Vault V2s (Felix V2 and friends) are ERC-4626 too, so deposit/redeem work the same way.
    for (const v of d.vaultV2s?.items ?? []) {
      if (!v.listed || (v.totalAssetsUsd ?? 0) < 100_000) continue;
      vaults.set(v.address.toLowerCase(), { address: v.address, symbol: v.symbol, name: v.name, curator: v.name.split(" ")[0], asset: v.asset, apy: v.netApy != null && v.netApy < 1 ? v.netApy * 100 : undefined });
    }
  }
  metaMemo = { at: Date.now(), markets: [...markets.values()], vaults: [...vaults.values()] };
  return metaMemo;
}

let mMemo: { at: number; v: MorphoMarket[] } | null = null;
/** Morpho Blue markets on HyperEVM with live on-chain liquidity and borrow APY. */
export async function morphoMarkets(): Promise<MorphoMarket[]> {
  if (mMemo && Date.now() - mMemo.at < TTL) return mMemo.v;
  const [{ markets }, px] = await Promise.all([meta(), mids()]);
  const states = await evm.multicall({ allowFailure: true, contracts: markets.map((m) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [m.id] as const })) });
  const rates = await evm.multicall({
    allowFailure: true,
    contracts: markets.map((m, i) => {
      const s = states[i].status === "success" ? (states[i].result as readonly bigint[]) : [0n, 0n, 0n, 0n, 0n, 0n];
      return { address: m.irm, abi: irmAbi, functionName: "borrowRateView" as const, args: [toParams({ loanToken: m.loan.address, collateralToken: m.collateral.address, oracle: m.oracle, irm: m.irm, lltv: m.lltv }), { totalSupplyAssets: s[0], totalSupplyShares: s[1], totalBorrowAssets: s[2], totalBorrowShares: s[3], lastUpdate: s[4], fee: s[5] }] as const };
    })
  });
  const v: MorphoMarket[] = [];
  markets.forEach((m, i) => {
    if (states[i].status !== "success" || rates[i].status !== "success") return;
    const s = states[i].result as readonly bigint[];
    const perSec = Number(rates[i].result as bigint) / 1e18;
    const borrowApy = (Math.exp(perSec * YEAR) - 1) * 100;
    const util = s[0] > 0n ? Number(s[2]) / Number(s[0]) : 0;
    const fee = Number(s[5]) / 1e18;
    const loan = withPx(m.loan, px);
    const liquidity = Number(s[0] - s[2]) / 10 ** m.loan.decimals;
    if (borrowApy > 500) return;
    v.push({
      id: m.id, lltv: Number(BigInt(m.lltv)) / 1e18, borrowApy, supplyApy: borrowApy * util * (1 - fee), liquidityUsd: liquidity * loan.priceUsd,
      loan, collateral: withPx(m.collateral, px),
      params: { loanToken: m.loan.address, collateralToken: m.collateral.address, oracle: m.oracle, irm: m.irm, lltv: m.lltv }
    });
  });
  mMemo = { at: Date.now(), v };
  return v;
}

let vMemo: { at: number; v: MorphoVault[] } | null = null;
/** Curated MetaMorpho vaults on HyperEVM (Felix, Gauntlet, MEV Capital) with TVL read on-chain. */
export async function morphoVaults(): Promise<MorphoVault[]> {
  if (vMemo && Date.now() - vMemo.at < TTL) return vMemo.v;
  const [{ vaults }, px, rows] = await Promise.all([meta(), mids(), loadLenderData().catch(() => [])]);
  const totals = await evm.multicall({ allowFailure: true, contracts: vaults.map((x) => ({ address: x.address, abi: parseAbi(["function totalAssets() view returns (uint256)"]), functionName: "totalAssets" as const })) });
  const v: MorphoVault[] = [];
  vaults.forEach((x, i) => {
    if (totals[i].status !== "success") return;
    const asset = withPx(x.asset, px);
    // DefiLlama lists Morpho vaults under their share symbol (FEUSDC, GTUSDCC…), a fallback when Morpho's API is down.
    const llama = rows.find((r) => r.project === "morpho-blue" && r.symbol === x.symbol.toUpperCase())?.apyBase;
    const apy = x.apy ?? llama ?? null;
    if (apy == null) return;
    v.push({ address: x.address, symbol: x.symbol, name: x.name, curator: x.curator, apy, tvlUsd: (Number(totals[i].result as bigint) / 10 ** asset.decimals) * asset.priceUsd, asset });
  });
  vMemo = { at: Date.now(), v: v.sort((a, b) => b.tvlUsd - a.tvlUsd) };
  return vMemo.v;
}

/** A wallet's open Morpho Blue borrows on HyperEVM, read from the chain. */
export async function morphoPositions(user: Address): Promise<MorphoPosition[]> {
  const markets = await morphoMarkets();
  const pos = await evm.multicall({ allowFailure: true, contracts: markets.map((m) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [m.id, user] as const })) });
  const open = markets.map((m, i) => ({ m, p: pos[i].status === "success" ? (pos[i].result as readonly [bigint, bigint, bigint]) : null })).filter((x) => x.p && (x.p[1] > 0n || x.p[2] > 0n));
  return Promise.all(open.map(async ({ m, p }) => {
    const [state, price] = await Promise.all([
      evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [m.id] }),
      evm.readContract({ address: m.params.oracle, abi: oracleAbi, functionName: "price" })
    ]);
    const debtWei = p![1] > 0n ? sharesToAssets(p![1], state[2], state[3]) : 0n;
    const collateral = Number(p![2]) / 10 ** m.collateral.decimals;
    const debt = Number(debtWei) / 10 ** m.loan.decimals;
    // Oracle price = loan units per collateral unit × 1e36 (decimals-adjusted), so coll × price / 1e36 is in loan wei.
    const collInLoan = Number((p![2] * price) / 10n ** 36n) / 10 ** m.loan.decimals;
    const hf = debt > 0 ? (collInLoan * m.lltv) / debt : null;
    const lp = m.loan.priceUsd;
    return {
      market: m, collateral, debt, borrowShares: p![1].toString(),
      collateralUsd: collInLoan * lp, debtUsd: debt * lp, healthFactor: hf,
      liqPrice: debt > 0 && collateral > 0 ? (debt / (collateral * m.lltv)) * lp : null
    };
  }));
}

/** A wallet's MetaMorpho vault deposits on HyperEVM. */
export async function vaultPositions(user: Address): Promise<VaultPosition[]> {
  const vaults = await morphoVaults();
  const bal = await evm.multicall({ allowFailure: true, contracts: vaults.map((v) => ({ address: v.address, abi: vaultAbi, functionName: "balanceOf" as const, args: [user] as const })) });
  const held = vaults.map((v, i) => ({ v, s: bal[i].status === "success" ? (bal[i].result as bigint) : 0n })).filter((x) => x.s > 0n);
  return Promise.all(held.map(async ({ v, s }) => {
    const a = await evm.readContract({ address: v.address, abi: vaultAbi, functionName: "convertToAssets", args: [s] });
    const assets = Number(a) / 10 ** v.asset.decimals;
    return { vault: v, shares: s.toString(), assets, usd: assets * v.asset.priceUsd };
  }));
}
