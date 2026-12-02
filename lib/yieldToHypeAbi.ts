import { parseAbi, type Address } from "viem";

/** Address and ABI of AmphoraYieldToHype, safe to import from client code (the keeper lives in ./yieldToHype). */
export const YIELD_TO_HYPE = (process.env.NEXT_PUBLIC_YIELD_TO_HYPE || "") as Address | "";
export const WHYPE = "0x5555555555555555555555555555555555555555" as Address;

export const yieldToHypeAbi = parseAbi([
  "function setPlan(address vault, uint256 baseline, uint256 minHarvest, uint64 every)",
  "function cancel()",
  "function plans(address) view returns (address vault, uint128 baseline, uint128 minHarvest, uint64 every, uint64 last)",
  "function harvestable(address user) view returns (uint256)",
  "function harvest(address user, bytes route, uint256 minOut)",
  "function allowedVault(address) view returns (bool)",
  "function cap() view returns (uint256)",
  "function totalBaseline() view returns (uint256)",
  "function minHypeFor(uint256 assets) view returns (uint256)",
  "function valueOf(address user, address vault) view returns (uint256)",
  "event Harvested(address indexed user, address indexed vault, uint256 interest, uint256 hypeOut)"
]);
