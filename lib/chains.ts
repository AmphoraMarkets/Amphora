import { defineChain } from "viem";

/** Kinetiq's Elysium mainnet. Not the Vulcan Forged "Elysium" (1338/1339) that ships in viem/chains. */
export const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" } }
});

export const hyperEvm = defineChain({
  id: 999,
  name: "HyperEVM",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  // NEXT_PUBLIC_HYPEREVM_RPC points every default client at another node (end-to-end tests use a local fork).
  rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_HYPEREVM_RPC || "https://rpc.hyperliquid.xyz/evm"] } },
  blockExplorers: { default: { name: "HyperEVMScan", url: "https://hyperevmscan.io" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11", blockCreated: 13051 } }
});
export const EXPLORER = "https://hyperevmscan.io";
