import { parseAbi, type Address, type Hex } from "viem";

/** Morpho Blue singleton on HyperEVM. Markets are isolated pairs keyed by id = keccak(MarketParams). */
export const MORPHO: Address = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";

export type MarketParams = { loanToken: Address; collateralToken: Address; oracle: Address; irm: Address; lltv: bigint };
export type MorphoToken = { symbol: string; address: Address; decimals: number; priceUsd: number };
export type MorphoMarket = {
  id: Hex; lltv: number; borrowApy: number; supplyApy: number; liquidityUsd: number;
  loan: MorphoToken; collateral: MorphoToken;
  /** lltv as an 18-decimal string so the object survives JSON. */
  params: { loanToken: Address; collateralToken: Address; oracle: Address; irm: Address; lltv: string };
};
export type MorphoVault = { address: Address; symbol: string; name: string; curator: string; apy: number; tvlUsd: number; asset: MorphoToken;
  /** Deposit room left under the curator's caps (MetaMorpho V1 only; V2 vaults report none). */
  roomUsd?: number;
  /** Share of the vault's assets that could be withdrawn right now (idle + free liquidity in its markets). */
  liquidShare?: number;
  /** Performance fee (0–1) and where the money sits, per Morpho market (V2: through its market adapters). */
  fee?: number;
  alloc?: VaultAlloc[] };
export type VaultAlloc = { marketId: Hex; collateral: string; lltv: number; oracle: Address; usd: number; share: number; supplyApy: number; utilization: number; liquidUsd: number };
export type MorphoPosition = {
  market: MorphoMarket;
  collateral: number; debt: number; borrowShares: string;
  collateralUsd: number; debtUsd: number; healthFactor: number | null; liqPrice: number | null;
};
export type VaultPosition = { vault: MorphoVault; shares: string; assets: number; usd: number };

export const toParams = (p: MorphoMarket["params"]): MarketParams => ({ ...p, lltv: BigInt(p.lltv) });

const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
export const morphoAbi = parseAbi([
  `function supplyCollateral(${MP} marketParams, uint256 assets, address onBehalf, bytes data)`,
  `function withdrawCollateral(${MP} marketParams, uint256 assets, address onBehalf, address receiver)`,
  `function borrow(${MP} marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256, uint256)`,
  `function repay(${MP} marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)`,
  "function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)",
  "function isAuthorized(address authorizer, address authorized) view returns (bool)",
  "function setAuthorization(address authorized, bool newIsAuthorized)",
  "function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)"
]);
export const oracleAbi = parseAbi(["function price() view returns (uint256)"]);
export const vaultAbi = parseAbi([
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function convertToShares(uint256 assets) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function maxRedeem(address owner) view returns (uint256)",
  "function asset() view returns (address)"
]);

/** Debt in loan-token units from borrow shares, rounded up like Morpho does. */
export function sharesToAssets(shares: bigint, totalAssets: bigint, totalShares: bigint) {
  return (shares * (totalAssets + 1n) + (totalShares + 1_000_000n) - 1n) / (totalShares + 1_000_000n);
}

/** AmphoraMorphoSwap helper (one-transaction collateral swap via Morpho flash loan). Unset until deployed. */
export const MORPHO_SWAP = (process.env.NEXT_PUBLIC_MORPHO_SWAP || "") as Address | "";
export const morphoSwapAbi = parseAbi([
  `function swapCollateral(${MP} src, ${MP} dst, bytes swapData, uint256 minCollateralOut)`,
  `function leverage(${MP} m, uint256 addCollateral, uint256 borrowAssets, bytes swapData, uint256 minCollateralOut)`,
  `function close(${MP} m, bytes swapData, uint256 minLoanOut)`
]);

/** AmphoraProtector (auto-protect: keeper deleverages to the borrower's own target). Unset until deployed. */
export const PROTECTOR = (process.env.NEXT_PUBLIC_PROTECTOR || "") as Address | "";
export const protectorAbi = parseAbi([
  `function setProtection(${MP} m, uint16 triggerBps, uint16 targetBps, uint16 slippageBps)`,
  "function cancel(bytes32 market)",
  "function configs(address user, bytes32 market) view returns (uint16 triggerBps, uint16 targetBps, uint16 slippageBps, bool active)",
  `function ltvBps(${MP} m, address user) view returns (uint256)`,
  `function protect(${MP} m, address user, uint256 repayAssets, uint256 withdrawCollateral, bytes swapData)`
]);

/** AmphoraRefinancer (auto-refinance between Morpho markets the borrower approved). Unset until deployed. */
export const REFINANCER = (process.env.NEXT_PUBLIC_REFINANCER || "") as Address | "";
export const refinancerAbi = parseAbi([
  "function setRule(bytes32[] markets, uint16 gapBps, uint16 maxLtvBps)",
  "function cancel()",
  "function rules(address user) view returns (uint16 gapBps, uint16 maxLtvBps, bool active)",
  "function marketsOf(address user) view returns (bytes32[])",
  `function rateWith(${MP} m, uint256 extraDebt) view returns (uint256)`,
  `function refinance(${MP} src, ${MP} dst, address user)`
]);

/** AmphoraStops (stop-loss / take-profit that closes a Morpho position). Unset until deployed. */
export const STOPS = (process.env.NEXT_PUBLIC_STOPS || "") as Address | "";
export const stopsAbi = parseAbi([
  `function setOrder(${MP} m, uint256 stopPrice, uint256 takePrice, uint16 slippageBps)`,
  "function cancel(bytes32 market)",
  "function orders(address user, bytes32 market) view returns (uint256 stopPrice, uint256 takePrice, uint16 slippageBps, bool active)",
  `function triggered(${MP} m, address user) view returns (bool)`,
  `function execute(${MP} m, address user, bytes swapData)`
]);

/** AmphoraMigrator (debt swap on Morpho or HyperLend/HypurrFi, and HyperLend/HypurrFi → Morpho moves). Unset until deployed. */
export const MIGRATOR = (process.env.NEXT_PUBLIC_MIGRATOR || "") as Address | "";
export const migratorAbi = parseAbi([
  `function morphoDebtSwap(${MP} src, ${MP} dst, uint256 maxBorrow, bytes swapData)`,
  "function aaveDebtSwap(address pool, address oldDebt, address newDebt, uint256 maxBorrow, bytes swapData)",
  `function aaveToMorpho(address pool, ${MP} dst)`,
  `function morphoToFelix(${MP} src, (uint256 branch, uint256 ownerIndex, uint256 bold, uint256 rate, uint256 maxFee) p, bytes swapData)`,
  "function aaveToFelix(address pool, address debtToken, (uint256 branch, uint256 ownerIndex, uint256 bold, uint256 rate, uint256 maxFee) p, bytes swapData)",
  "function allowFelixBranch(uint256 id, address bo, address coll)",
  "function setFeUsd(address t)",
  "function allowPool(address pool, address dataProvider)",
  "function dataProvider(address pool) view returns (address)"
]);
export const delegationAbi = parseAbi([
  "function approveDelegation(address delegatee, uint256 amount)",
  "function borrowAllowance(address fromUser, address toUser) view returns (uint256)"
]);

/** AmphoraAutoRefi (cross-lender auto-refinance, no swap). Unset until deployed. */
export const AUTO_REFI = (process.env.NEXT_PUBLIC_AUTO_REFI || "") as Address | "";
export const autoRefiAbi = parseAbi([
  "function configure(uint16 minSavingBps, uint64 cooldown, bool active)",
  "function cfg(address) view returns (uint16 minSavingBps, uint64 cooldown, uint64 last, bool active)",
  "function aaveRate(address pool, address asset) view returns (uint256)",
  `function morphoRate(${MP} m) view returns (uint256)`,
  `function aaveToMorpho(address user, address pool, ${MP} dst)`,
  `function morphoToAave(address user, ${MP} src, address pool)`,
  "function aaveToAave(address user, address fromPool, address toPool, address coll, address debtToken)",
  "function allowPool(address pool, address dp)"
]);
/** AmphoraAutoYield (auto-yield between a lender's own vaults; auto-repay a loan from vault yield). Unset until deployed. */
export const AUTO_YIELD = (process.env.NEXT_PUBLIC_AUTO_YIELD || "") as Address | "";
export const autoYieldAbi = parseAbi([
  "function setVaults(address[] vaults, bool allowed, uint64 cooldown)",
  "function allowedVault(address user, address vault) view returns (bool)",
  "function yieldCfg(address) view returns (uint64 cooldown, uint64 lastMove)",
  "function rebalance(address user, address from, address to, uint256 shares)",
  `function setRepayMorpho(address vault, ${MP} m, uint256 baseline, uint256 minHarvest, uint64 every)`,
  "function setRepayAave(address vault, address pool, uint256 baseline, uint256 minHarvest, uint64 every)",
  "function cancelRepay()",
  "function repayCfg(address) view returns (address vault, uint256 baseline, uint256 minHarvest, uint64 every, uint64 last, uint8 kind, address pool)",
  "function harvestable(address user) view returns (uint256)",
  "function harvestToRepay(address user)",
  "function allowPool(address pool, bool ok)"
]);

/** AmphoraRateOrder (borrow limit orders filled by the keeper when the rate is at or under the cap). Unset until deployed. */
export const RATE_ORDER = (process.env.NEXT_PUBLIC_RATE_ORDER || "") as Address | "";
export const rateOrderAbi = parseAbi([
  `function placeMorpho(${MP} m, uint256 collAmount, uint256 borrowAmount, uint256 maxRate, uint64 expiry) returns (uint256)`,
  "function placeAave(address pool, address coll, address debt, uint256 collAmount, uint256 borrowAmount, uint256 maxRate, uint64 expiry) returns (uint256)",
  "function cancel(uint256 id)",
  "function count() view returns (uint256)",
  "function orders(uint256) view returns (address user, bool morpho, bool open, uint64 expiry, address pool, address coll, address debt, uint256 collAmount, uint256 borrowAmount, uint256 maxRate)",
  "function rateOf(uint256 id) view returns (uint256)",
  "function fill(uint256 id)",
  "function allowPool(address pool, address dp)"
]);
/** AmphoraMigrator additions: hand a loan to another wallet, close an Aave loan with its collateral. */
export const migratorExtraAbi = parseAbi([
  "function setAcceptFrom(address from, bool ok)",
  "function acceptsFrom(address to, address from) view returns (bool)",
  `function transferMorpho(${MP} m, address to)`,
  "function transferAave(address pool, address coll, address debtToken, address to)",
  "function closeAave(address pool, address coll, address debtToken, bytes swapData, uint256 minOut)"
]);
