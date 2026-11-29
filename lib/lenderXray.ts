import { parseAbi, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS, dataProviderAbi } from "./aave";
import { FELIX, felixPrice } from "./felix";
import type { RiskRow } from "./risk";
import type { Flag } from "./vaultFlags";
import { riskCoin } from "./vaultFlags";

/** Lender X-ray: every reserve or branch of a lender with its live risk settings, usage and oracle, read on-chain. */
const listAbi = parseAbi(["function getReservesList() view returns (address[])", "function getReserveCaps(address) view returns (uint256 borrowCap, uint256 supplyCap)", "function ADDRESSES_PROVIDER() view returns (address)", "function getPriceOracle() view returns (address)", "function getSourceOfAsset(address) view returns (address)", "function getAssetPrice(address) view returns (uint256)"]);
const tokAbi = parseAbi(["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
const dpAbi = parseAbi(["function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)"]);
const tmAbi = parseAbi(["function getEntireBranchColl() view returns (uint256)", "function getEntireBranchDebt() view returns (uint256)", "function getTroveIdsCount() view returns (uint256)", "function shutdownTime() view returns (uint256)"]);
const boAbi = parseAbi(["function MCR() view returns (uint256)", "function CCR() view returns (uint256)"]);

export const XRAY_LENDERS = { hyperlend: "HyperLend", hypurrfi: "HypurrFi", felix: "Felix" } as const;
export type XrayLender = keyof typeof XRAY_LENDERS;

export type Reserve = {
  asset: Address; symbol: string; priceUsd: number; oracle: Address;
  supplyUsd: number; borrowUsd: number; utilization: number; supplyApy: number; borrowApy: number;
  maxLtv: number; liqThreshold: number; liqBonus: number; collateral: boolean; borrowing: boolean; frozen: boolean; paused: boolean;
  supplyCapUse: number | null; borrowCapUse: number | null;
};
export type Branch = { coll: string; collateralUsd: number; debtUsd: number; troves: number; mcr: number; ccr: number; tcr: number; priceUsd: number; shutdown: boolean };

const RAY = 1e27;
const toApy = (rateRay: bigint) => (Math.exp(Number(rateRay) / RAY) - 1) * 100;

export async function aaveXray(id: "hyperlend" | "hypurrfi"): Promise<Reserve[]> {
  const m = AAVE_MARKETS[id];
  const list = await evm.readContract({ address: m.pool, abi: listAbi, functionName: "getReservesList" });
  const ap = await evm.readContract({ address: m.pool, abi: listAbi, functionName: "ADDRESSES_PROVIDER" });
  const oracle = await evm.readContract({ address: ap, abi: listAbi, functionName: "getPriceOracle" });
  const mc = <T,>(calls: { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[] }[]) => evm.multicall({ allowFailure: true, contracts: calls as never }) as Promise<{ status: string; result?: T }[]>;
  const [cfg, caps, paused, data, sym, dec, src, px] = await Promise.all([
    mc(list.map((a) => ({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [a] }))),
    mc(list.map((a) => ({ address: m.dataProvider, abi: listAbi, functionName: "getReserveCaps", args: [a] }))),
    mc(list.map((a) => ({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getPaused", args: [a] }))),
    mc(list.map((a) => ({ address: m.dataProvider, abi: dpAbi, functionName: "getReserveData", args: [a] }))),
    mc(list.map((a) => ({ address: a, abi: tokAbi, functionName: "symbol" }))),
    mc(list.map((a) => ({ address: a, abi: tokAbi, functionName: "decimals" }))),
    mc(list.map((a) => ({ address: oracle, abi: listAbi, functionName: "getSourceOfAsset", args: [a] }))),
    mc(list.map((a) => ({ address: oracle, abi: listAbi, functionName: "getAssetPrice", args: [a] })))
  ]);
  const out: Reserve[] = [];
  list.forEach((a, i) => {
    if (cfg[i].status !== "success" || data[i].status !== "success") return;
    const c = cfg[i].result as readonly [bigint, bigint, bigint, bigint, bigint, boolean, boolean, boolean, boolean, boolean];
    const d = data[i].result as readonly bigint[];
    const decimals = dec[i].status === "success" ? Number(dec[i].result) : 18;
    const price = px[i].status === "success" ? Number(px[i].result as bigint) / 1e8 : 0;
    const supply = Number(d[2]) / 10 ** decimals, debt = (Number(d[3]) + Number(d[4])) / 10 ** decimals;
    const cp = caps[i].status === "success" ? (caps[i].result as readonly [bigint, bigint]) : null;
    if (!c[8]) return; // inactive reserve
    out.push({
      asset: a, symbol: sym[i].status === "success" ? String(sym[i].result) : a.slice(0, 8), priceUsd: price,
      oracle: (src[i].status === "success" ? src[i].result : oracle) as Address,
      supplyUsd: supply * price, borrowUsd: debt * price, utilization: supply > 0 ? debt / supply : 0,
      supplyApy: toApy(d[5]), borrowApy: toApy(d[6]),
      maxLtv: Number(c[1]) / 1e4, liqThreshold: Number(c[2]) / 1e4, liqBonus: c[3] > 0n ? Number(c[3]) / 1e4 - 1 : 0,
      collateral: c[5], borrowing: c[6], frozen: c[9], paused: paused[i].status === "success" ? Boolean(paused[i].result) : false,
      supplyCapUse: cp && cp[1] > 0n ? supply / Number(cp[1]) : null, borrowCapUse: cp && cp[0] > 0n ? debt / Number(cp[0]) : null
    });
  });
  return out.sort((x, y) => y.supplyUsd - x.supplyUsd);
}

export async function felixXray(mids: Record<string, number>): Promise<Branch[]> {
  return Promise.all(Object.entries(FELIX.branches).map(async ([k, b]) => {
    const [coll, debt, n, shut, mcr, ccr, p] = await Promise.all([
      evm.readContract({ address: b.tm, abi: tmAbi, functionName: "getEntireBranchColl" }),
      evm.readContract({ address: b.tm, abi: tmAbi, functionName: "getEntireBranchDebt" }),
      evm.readContract({ address: b.tm, abi: tmAbi, functionName: "getTroveIdsCount" }),
      evm.readContract({ address: b.tm, abi: tmAbi, functionName: "shutdownTime" }).catch(() => 0n),
      evm.readContract({ address: b.bo, abi: boAbi, functionName: "MCR" }),
      evm.readContract({ address: b.bo, abi: boAbi, functionName: "CCR" }),
      felixPrice(evm as never, b.price).catch(() => 0n)
    ]);
    const price = p > 0n ? Number(p) / 1e18 : (mids[k === "BTC" ? "BTC" : "HYPE"] ?? 0);
    const collUsd = (Number(coll) / 1e18) * price, debtUsd = Number(debt) / 1e18;
    return { coll: k, collateralUsd: collUsd, debtUsd, troves: Number(n), mcr: Number(mcr) / 1e18, ccr: Number(ccr) / 1e18, tcr: debtUsd > 0 ? collUsd / debtUsd : 0, priceUsd: price, shutdown: shut > 0n };
  }));
}

export function reserveFlags(rs: Reserve[], risk: RiskRow[], mids: Record<string, number>): Flag[] {
  const f: Flag[] = [];
  for (const r of rs) {
    if (r.supplyUsd < 50_000) continue;
    if (r.paused) f.push({ level: "warn", text: `${r.symbol} is paused: no supply, borrow, repay or withdraw until it is unpaused.` });
    else if (r.frozen) f.push({ level: "warn", text: `${r.symbol} is frozen: no new supply or borrowing; existing positions can still repay and withdraw.` });
    if (r.utilization > 0.95) f.push({ level: "warn", text: `${r.symbol} is ${Math.round(r.utilization * 100)}% borrowed: suppliers may have to wait to withdraw, and its rate is at the steep part of the curve.` });
    if (r.supplyCapUse != null && r.supplyCapUse > 0.97) f.push({ level: "info", text: r.supplyCapUse >= 1 ? `${r.symbol} is at or over its supply cap: new deposits are refused.` : `${r.symbol} supply cap is ${Math.round(r.supplyCapUse * 100)}% used: new deposits may be refused soon.` });
    if (r.borrowCapUse != null && r.borrowCapUse > 0.97 && r.borrowing) f.push({ level: "info", text: `${r.symbol} borrow cap is ${Math.round(r.borrowCapUse * 100)}% used: new borrowing may be refused.` });
    const coin = riskCoin(r.symbol);
    const row = coin ? risk.find((x) => x.coin === coin) : null;
    if (row && r.collateral && r.maxLtv > 0 && r.liqThreshold > row.liqThreshold + 0.05) f.push({ level: "warn", text: `${r.symbol} liquidates at ${Math.round(r.liqThreshold * 100)}% LTV, above Amphora's depth-based line for ${coin} (${Math.round(row.liqThreshold * 100)}%).` });
    const mid = coin ? mids[coin] : undefined;
    if (mid && r.priceUsd > 0 && coin === r.symbol.replace(/^W|^U/, "") && Math.abs(r.priceUsd / mid - 1) > 0.02) f.push({ level: "info", text: `${r.symbol} oracle reads $${r.priceUsd.toFixed(2)}, ${((r.priceUsd / mid - 1) * 100).toFixed(1)}% from Hyperliquid's $${mid.toFixed(2)}.` });
  }
  return f;
}

export function branchFlags(bs: Branch[]): Flag[] {
  const f: Flag[] = [];
  for (const b of bs) {
    if (b.shutdown) f.push({ level: "warn", text: `${b.coll} branch is shut down: no new troves; existing ones can only close.` });
    else if (b.debtUsd > 0 && b.tcr < b.ccr) f.push({ level: "warn", text: `${b.coll} branch is below its critical ratio (${(b.tcr * 100).toFixed(0)}% vs ${(b.ccr * 100).toFixed(0)}%): borrowing that lowers the ratio is restricted.` });
    else if (b.debtUsd > 0 && b.tcr < b.ccr * 1.15) f.push({ level: "info", text: `${b.coll} branch ratio ${(b.tcr * 100).toFixed(0)}% is close to its ${(b.ccr * 100).toFixed(0)}% critical line.` });
  }
  return f;
}

