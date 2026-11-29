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
  ETH: { symbol: "UETH", address: "0xBe6727B535545C67d5cAa73dEa54865B92CF7907", decimals: 18 }
};
export const BORROW_TOKENS: Record<string, Token> = {
  USDC: { symbol: "USDC", address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", decimals: 6 },
  USDT0: { symbol: "USD₮0", address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb", decimals: 6 }
};

export const poolAbi = parseAbi([
  "function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)",
  "function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf)",
  "function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)"
]);
export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)"
]);
export const wethAbi = parseAbi(["function deposit() payable"]);
export const dataProviderAbi = parseAbi([
  "function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)",
  "function getPaused(address asset) view returns (bool)"
]);
