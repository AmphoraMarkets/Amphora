import { parseAbi, type Address } from "viem";

/** Aave v3 style money markets on HyperEVM that Amphora can route a borrow into directly. */
export const AAVE_MARKETS: Record<string, { pool: Address; dataProvider: Address; name: string }> = {
  hyperlend: { name: "HyperLend", pool: "0x00A89d7a5A02160f20150EbEA7a2b5E4879A1A8b", dataProvider: "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326" },
  hypurrfi: { name: "HypurrFi", pool: "0xceCcE0EB9DD2Ef7996e01e25DD70e461F918A14b", dataProvider: "0x895C799a5bbdCb63B80bEE5BD94E7b9138D977d6" }
};

export type Token = { symbol: string; address: Address; decimals: number; native?: boolean };
/** Collateral keys used in the UI → the token the lender actually holds. HYPE is wrapped to WHYPE first. */
export const COLLATERAL_TOKENS: Record<string, Token> = {
  HYPE: { symbol: "WHYPE", address: "0x5555555555555555555555555555555555555555", decimals: 18, native: true },
  kHYPE: { symbol: "kHYPE", address: "0xfD739d4e423301CE9385c1fb8850539D657C296D", decimals: 18 },
  BTC: { symbol: "UBTC", address: "0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463", decimals: 8 },
  ETH: { symbol: "UETH", address: "0xBe6727B535545C67d5cAa73dEa54865B92CF7907", decimals: 18 },
  SOL: { symbol: "USOL", address: "0x068f321Fa8Fb9f0D135f290Ef6a3e2813e1c8A29", decimals: 9 }
};
export const BORROW_TOKENS: Record<string, Token> = {
  USDC: { symbol: "USDC", address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", decimals: 6 },
  USDT0: { symbol: "USD₮0", address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb", decimals: 6 }
};

export const poolAbi = parseAbi([
  "function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)",
  "function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf)",
  "function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) returns (uint256)",
  "function withdraw(address asset, uint256 amount, address to) returns (uint256)",
  "function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)"
]);
export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)"
]);
export const wethAbi = parseAbi(["function deposit() payable", "function withdraw(uint256 wad)"]);
export const dataProviderAbi = parseAbi([
  "function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)",
  "function getPaused(address asset) view returns (bool)",
  "function getReserveCaps(address asset) view returns (uint256 borrowCap, uint256 supplyCap)",
  "function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)"
]);

/** Assets shown in the cross-lender portfolio. */
export const PORTFOLIO_TOKENS: Token[] = [
  { symbol: "HYPE", address: "0x5555555555555555555555555555555555555555", decimals: 18 },
  { symbol: "kHYPE", address: "0xfD739d4e423301CE9385c1fb8850539D657C296D", decimals: 18 },
  { symbol: "wstHYPE", address: "0x94e8396e0869c9F2200760aF0621aFd240E1CF38", decimals: 18 },
  { symbol: "beHYPE", address: "0xd8FC8F0b03eBA61F64D08B0bef69d80916E5DdA9", decimals: 18 },
  { symbol: "BTC", address: "0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463", decimals: 8 },
  { symbol: "ETH", address: "0xBe6727B535545C67d5cAa73dEa54865B92CF7907", decimals: 18 },
  { symbol: "SOL", address: "0x068f321Fa8Fb9f0D135f290Ef6a3e2813e1c8A29", decimals: 9 },
  { symbol: "USDC", address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", decimals: 6 },
  { symbol: "USD₮0", address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb", decimals: 6 },
  { symbol: "USDH", address: "0x111111a1a0667d36bD57c0A9f569b98057111111", decimals: 6 },
  { symbol: "USDe", address: "0x5d3a1Ff2b6BAb83b63cd9AD0787074081a52ef34", decimals: 18 }
];
export const userReserveAbi = parseAbi([
  "function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)"
]);

export type LenderPosition = {
  id: string; name: string; url: string;
  collateralUsd: number; debtUsd: number; availableUsd: number; liqThreshold: number; healthFactor: number | null;
  supplied: { symbol: string; amount: number; collateral: boolean; address: Address; decimals: number }[];
  borrowed: { symbol: string; amount: number; address: Address; decimals: number }[];
};

export const WHYPE = "0x5555555555555555555555555555555555555555" as Address;
/** Rough USD price for a portfolio symbol from Hyperliquid mids (stables = 1). */
export function priceOf(symbol: string, mids: Record<string, number>): number {
  if (/USD/.test(symbol)) return 1;
  if (/HYPE/.test(symbol)) return mids.HYPE ?? 0;
  return mids[symbol] ?? mids[symbol.replace(/^U(?=BTC|ETH)/, "")] ?? 0;
}

/** AmphoraAaveGuard (auto-protect + stop/take for HyperLend and HypurrFi loans). Unset until deployed. */
export const AAVE_GUARD = (process.env.NEXT_PUBLIC_AAVE_GUARD || "") as Address | "";
export const aaveGuardAbi = parseAbi([
  "function setGuard(address pool, address coll, address debt, uint64 triggerHf, uint64 targetHf, uint128 stopPrice, uint128 takePrice, uint16 slippageBps)",
  "function cancel(bytes32 k)",
  "function key(address pool, address coll, address debt) pure returns (bytes32)",
  "function guards(address user, bytes32 k) view returns (uint64 triggerHf, uint64 targetHf, uint128 stopPrice, uint128 takePrice, uint16 slippageBps, bool active)",
  "function healthFactor(address pool, address user) view returns (uint256)",
  "function price(address pool, address asset) view returns (uint256)",
  "function protect(address user, address pool, address coll, address debt, uint256 repayAmount, uint256 withdrawAmount, bytes swapData)",
  "function close(address user, address pool, address coll, address debt, bytes swapData)"
]);
export const reserveTokensAbi = parseAbi(["function getReserveTokensAddresses(address asset) view returns (address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress)"]);
