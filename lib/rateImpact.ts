import { parseAbi, type Address, type Hex } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS, BORROW_TOKENS } from "./aave";
import { MORPHO, morphoAbi, type MorphoMarket } from "./morpho";
import type { BorrowKey } from "./rates";

/**
 * How a borrow of a given size moves each lender's variable rate, from the lender's own interest-rate model:
 * Aave v3 pools (HyperLend, HypurrFi) use a kinked curve on utilization; Morpho markets use the AdaptiveCurveIrm
 * curve around 90% utilization. Returned as APY percent, the same unit the app shows.
 */
const poolAbi = parseAbi(["function getReserveData(address) view returns ((uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt))"]);
const dpAbi = parseAbi(["function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)"]);
const stratAbi = parseAbi([
  "function getInterestRateDataBps(address) view returns ((uint16 optimalUsageRatio, uint32 baseVariableBorrowRate, uint32 variableRateSlope1, uint32 variableRateSlope2))",
  "function OPTIMAL_USAGE_RATIO() view returns (uint256)", "function getBaseVariableBorrowRate() view returns (uint256)",
  "function getVariableRateSlope1() view returns (uint256)", "function getVariableRateSlope2() view returns (uint256)"
]);
const irmAbi = parseAbi(["function rateAtTarget(bytes32 id) view returns (int256)"]);

const YEAR = 365 * 24 * 3600;
const apy = (apr: number) => (Math.exp(apr) - 1) * 100;

/** Aave v3 kinked curve: base + slope1·U/Uopt below the kink, + slope2·(U−Uopt)/(1−Uopt) above it (APR). */
export const aaveApr = (u: number, k: { opt: number; base: number; s1: number; s2: number }) =>
  u <= k.opt ? k.base + (k.s1 * u) / k.opt : k.base + k.s1 + (k.s2 * (u - k.opt)) / (1 - k.opt);

/** Morpho AdaptiveCurveIrm at fixed rate-at-target: steepness 4 around 90% utilization (per-second rate → APR). */
export function morphoApr(u: number, rateAtTargetPerSec: number) {
  const err = u > 0.9 ? (u - 0.9) / 0.1 : (u - 0.9) / 0.9;
  const coeff = err < 0 ? 1 - 1 / 4 : 4 - 1;
  return (coeff * err + 1) * rateAtTargetPerSec * YEAR;
}

export async function aaveCurve(lenderId: string, asset: Address) {
  const m = AAVE_MARKETS[lenderId];
  const [rd, dp] = await Promise.all([
    evm.readContract({ address: m.pool, abi: poolAbi, functionName: "getReserveData", args: [asset] }),
    evm.readContract({ address: m.dataProvider, abi: dpAbi, functionName: "getReserveData", args: [asset] })
  ]);
  const s = rd.interestRateStrategyAddress;
  const v2 = await evm.readContract({ address: s, abi: stratAbi, functionName: "getInterestRateDataBps", args: [asset] }).catch(() => null);
  let k: { opt: number; base: number; s1: number; s2: number };
  if (v2) k = { opt: v2.optimalUsageRatio / 1e4, base: v2.baseVariableBorrowRate / 1e4, s1: v2.variableRateSlope1 / 1e4, s2: v2.variableRateSlope2 / 1e4 };
  else {
    const [o, b, s1, s2] = await Promise.all(["OPTIMAL_USAGE_RATIO", "getBaseVariableBorrowRate", "getVariableRateSlope1", "getVariableRateSlope2"].map((f) => evm.readContract({ address: s, abi: stratAbi, functionName: f as never }) as Promise<bigint>));
    k = { opt: Number(o) / 1e27, base: Number(b) / 1e27, s1: Number(s1) / 1e27, s2: Number(s2) / 1e27 };
  }
  return { k, supply: Number(dp[2]), debt: Number(dp[3]) + Number(dp[4]) };
}

export type Impact = { now: number; after: number; utilizationNow: number; utilizationAfter: number };

/** Borrow APY now and after borrowing `amount` (in token units) on an Aave pool. */
export async function aaveImpact(lenderId: string, borrow: BorrowKey, amount: number): Promise<Impact | null> {
  const t = BORROW_TOKENS[borrow];
  if (!t || !(lenderId in AAVE_MARKETS)) return null;
  const c = await aaveCurve(lenderId, t.address);
  if (c.supply <= 0) return null;
  const add = amount * 10 ** t.decimals;
  const u0 = c.debt / c.supply, u1 = Math.min(1, (c.debt + add) / c.supply);
  return { now: apy(aaveApr(u0, c.k)), after: apy(aaveApr(u1, c.k)), utilizationNow: u0, utilizationAfter: u1 };
}

/** Borrow APY now and after borrowing `amount` (token units) on a Morpho market. */
export async function morphoImpact(m: MorphoMarket, amount: number): Promise<Impact | null> {
  const [st, rat] = await Promise.all([
    evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [m.id as Hex] }),
    evm.readContract({ address: m.params.irm, abi: irmAbi, functionName: "rateAtTarget", args: [m.id as Hex] })
  ]);
  const supply = Number(st[0]), debt = Number(st[2]);
  if (supply <= 0) return null;
  const add = amount * 10 ** m.loan.decimals;
  const r = Number(rat) / 1e18;
  const u0 = debt / supply, u1 = Math.min(1, (debt + add) / supply);
  return { now: apy(morphoApr(u0, r)), after: apy(morphoApr(u1, r)), utilizationNow: u0, utilizationAfter: u1 };
}
