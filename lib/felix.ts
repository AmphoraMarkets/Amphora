import { encodeAbiParameters, keccak256, parseAbi, type Address } from "viem";

/** Felix CDP (Liquity V2 fork) branches on HyperEVM. Addresses from Felix developer docs. */
export const FELIX = {
  hintHelpers: "0xa32e89c658f7fdcc0bdb2717f253bacd99f864d4" as Address,
  feUSD: "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70" as Address,
  branches: {
    HYPE: { collIndex: 0n, coll: "0x5555555555555555555555555555555555555555" as Address, collSymbol: "HYPE", bo: "0x5b271dc20ba7beb8eee276eb4f1644b6a217f0a3" as Address, tm: "0x3100f4e7bda2ed2452d9a57eb30260ab071bbe62" as Address, nft: "0x5ad1512e7006fdbd0f3ebb8aa35c5e9234a03aa7" as Address, price: "0x12a1868b89789900e413a6241ca9032dd1873a51" as Address },
    BTC: { collIndex: 1n, coll: "0xefbd9cfe88235f0e648aefb52c8e8dc152a9ad6f" as Address, collSymbol: "BTC", bo: "0x36b7bd65276eda7cdc5f730da5cdb7ee7736672e" as Address, tm: "0xbbe5f227275f24b64bd290a91f55723a00214885" as Address, nft: "0xad8a43ac8da98990efa4d5ec7b91135965d5846b" as Address, price: "0xf59f338424062dd1d44a9b4dd2721128a45358ab" as Address },
    kHYPE: { collIndex: 2n, coll: "0xfD739d4e423301CE9385c1fb8850539D657C296D" as Address, collSymbol: "kHYPE", bo: "0x3a2a181ab6e4ffb77c87ee201041a0806dadc397" as Address, tm: "0x7c07bb77b1cf9a5b40d92f805c10d90c90957e4a" as Address, nft: "0x9d08780deec2270b8296f520b3fb28346abf6036" as Address, price: "0x0a04e685f12e47b22b03c3763add63f1dd73265c" as Address }
  }
} as const;
export type FelixBranch = keyof typeof FELIX.branches;

/** Minimums enforced by Felix's contracts (checked by simulation). */
export const FELIX_MIN_DEBT = 1000;
export const FELIX_MIN_RATE = 0.005;

export const troveNftAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)"
]);
export const troveManagerAbi = parseAbi([
  "function getLatestTroveData(uint256 troveId) view returns ((uint256 entireDebt, uint256 entireColl, uint256 redistBoldDebtGain, uint256 redistCollGain, uint256 accruedInterest, uint256 recordedDebt, uint256 annualInterestRate, uint256 weightedRecordedDebt, uint256 accruedBatchManagementFee, uint256 lastInterestRateAdjTime))",
  "function getTroveStatus(uint256 troveId) view returns (uint8)"
]);
export const borrowerOpsAbi = parseAbi([
  "function MCR() view returns (uint256)",
  "function openTrove(address _owner, uint256 _ownerIndex, uint256 _collAmount, uint256 _boldAmount, uint256 _upperHint, uint256 _lowerHint, uint256 _annualInterestRate, uint256 _maxUpfrontFee, address _addManager, address _removeManager, address _receiver) returns (uint256)"
]);
export const borrowerOpsManageAbi = parseAbi([
  "function addColl(uint256 _troveId, uint256 _collAmount)",
  "function withdrawColl(uint256 _troveId, uint256 _collWithdrawal)",
  "function adjustTrove(uint256 _troveId, uint256 _collChange, bool _isCollIncrease, uint256 _boldChange, bool _isDebtIncrease, uint256 _maxUpfrontFee)",
  "function adjustTroveInterestRate(uint256 _troveId, uint256 _newAnnualInterestRate, uint256 _upperHint, uint256 _lowerHint, uint256 _maxUpfrontFee)",
  "function closeTrove(uint256 _troveId)"
]);
/** Felix's BTC branch holds feUBTC, an 18-decimal wrapper of UBTC: deposit takes UBTC units, withdraw takes feUBTC units. */
export const FEUBTC = { address: "0xefbd9cfe88235f0e648aefb52c8e8dc152a9ad6f" as Address, ubtc: "0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463" as Address, scale: 10n ** 10n };
export const wrapperAbi = parseAbi(["function deposit(uint256 amount)", "function withdraw(uint256 amount)"]);
export const priceFeedAbi = parseAbi(["function lastGoodPrice() view returns (uint256)", "function fetchPrice() returns (uint256, bool)"]);

/**
 * Current branch price as Felix itself would use it. `lastGoodPrice` only moves when someone calls `fetchPrice`, so it
 * can be far stale (seen: kHYPE at $24 while HYPE was $64); simulating `fetchPrice` gives the live oracle value.
 */
export async function felixPrice(client: { simulateContract: (a: never) => Promise<{ result: readonly [bigint, boolean] }>; readContract: (a: never) => Promise<unknown> }, feed: Address): Promise<bigint> {
  try {
    const r = await client.simulateContract({ address: feed, abi: priceFeedAbi, functionName: "fetchPrice" } as never);
    if (r.result[0] > 0n) return r.result[0];
  } catch { /* fall back */ }
  return (await client.readContract({ address: feed, abi: priceFeedAbi, functionName: "lastGoodPrice" } as never)) as bigint;
}
export const hintHelpersAbi = parseAbi([
  "function predictOpenTroveUpfrontFee(uint256 _collIndex, uint256 _borrowedAmount, uint256 _interestRate) view returns (uint256)",
  "function predictAdjustTroveUpfrontFee(uint256 _collIndex, uint256 _troveId, uint256 _debtIncrease) view returns (uint256)",
  "function predictAdjustInterestRateUpfrontFee(uint256 _collIndex, uint256 _troveId, uint256 _newInterestRate) view returns (uint256)"
]);

export const troveId = (owner: Address, index: bigint) => BigInt(keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [owner, index])));

export type FelixTrove = {
  branch: FelixBranch; id: string; coll: number; debt: number; rate: number; price: number; mcr: number;
  collUsd: number; healthFactor: number; liquidationPrice: number;
};

/** Liquity V2 individual interest delegate (lets a chosen address change a trove's rate within set bounds). */
export const delegateAbi = parseAbi([
  "function setInterestIndividualDelegate(uint256 _troveId, address _delegate, uint128 _minInterestRate, uint128 _maxInterestRate, uint256 _newAnnualInterestRate, uint256 _upperHint, uint256 _lowerHint, uint256 _maxUpfrontFee, uint256 _minInterestRateChangePeriod)",
  "function removeInterestIndividualDelegate(uint256 _troveId)",
  "function getInterestIndividualDelegateOf(uint256 _troveId) view returns ((address account, uint128 minInterestRate, uint128 maxInterestRate, uint256 minInterestRateChangePeriod))",
  "function adjustTroveInterestRate(uint256 _troveId, uint256 _newAnnualInterestRate, uint256 _upperHint, uint256 _lowerHint, uint256 _maxUpfrontFee)"
]);

/** AmphoraFelixGuard (auto-protect + stop/take for Felix troves). Unset until deployed. */
export const FELIX_GUARD = (process.env.NEXT_PUBLIC_FELIX_GUARD || "") as Address | "";
export const felixGuardAbi = parseAbi([
  "function setGuard(uint256 branch, uint256 troveId, uint64 triggerIcr, uint64 targetIcr, uint128 stopPrice, uint128 takePrice, uint16 slippageBps)",
  "function cancelGuard(uint256 branch, uint256 troveId)",
  "function guards(uint256 branch, uint256 troveId) view returns (address owner, uint64 triggerIcr, uint64 targetIcr, uint128 stopPrice, uint128 takePrice, uint16 slippageBps, bool active)",
  "function state(uint256 branch, uint256 troveId) returns (uint256 debt, uint256 coll, uint256 price, uint256 icr)",
  "function protect(uint256 branch, uint256 troveId, uint256 flashUsdc, bytes swapIn, uint256 collOut, bytes swapOut)",
  "function close(uint256 branch, uint256 troveId, uint256 flashUsdc, bytes swapIn, bytes swapOut)",
  "function allowBranch(uint256 id, (address bo, address tm, address nft, address feed, address coll) b)"
]);
export const managersAbi = parseAbi([
  "function setRemoveManagerWithReceiver(uint256 troveId, address manager, address receiver)",
  "function removeManagerReceiverOf(uint256 troveId) view returns (address, address)",
  "function setRemoveManager(uint256 troveId, address manager)",
  "function setAddManager(uint256 troveId, address manager)",
  "function addManagerOf(uint256 troveId) view returns (address)"
]);
/** Branches the guard covers (collateral the router can sell): HYPE (WHYPE) and kHYPE. */
export const GUARD_BRANCHES: FelixBranch[] = ["HYPE", "kHYPE"];
