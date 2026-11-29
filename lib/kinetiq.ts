import { parseAbi, type Address } from "viem";

/** Kinetiq liquid staking on HyperEVM. Addresses from Kinetiq's integration docs. */
export const KINETIQ = {
  stakingManager: "0x393D0B87Ed38fc779FD9611144aE649BA6082109" as Address,
  stakingAccountant: "0x9209648Ec9D448EF57116B73A2f081835643dc7A" as Address,
  kHYPE: "0xfD739d4e423301CE9385c1fb8850539D657C296D" as Address,
  minStake: 5,
  withdrawalDays: 7
};
export const stakingManagerAbi = parseAbi(["function stake() payable", "function queueWithdrawal(uint256 kHYPEAmount)"]);
export const accountantAbi = parseAbi(["function kHYPEToHYPE(uint256) view returns (uint256)", "function HYPEToKHYPE(uint256) view returns (uint256)"]);
