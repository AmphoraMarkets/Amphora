import type { Address } from "viem";

/** Swaps on HyperEVM through the KyberSwap aggregator (routes across HyperEVM DEXes). */
const BASE = "https://aggregator-api.kyberswap.com/hyperevm/api/v1";
const HEADERS = { "x-client-id": "amphora", "content-type": "application/json" };
export const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as Address;

export type SwapToken = { symbol: string; address: Address; decimals: number; logo: string };
export const SWAP_TOKENS: SwapToken[] = [
  { symbol: "HYPE", address: NATIVE, decimals: 18, logo: "HYPE" },
  { symbol: "USDC", address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", decimals: 6, logo: "USDC" },
  { symbol: "USDT0", address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb", decimals: 6, logo: "USDT0" },
  { symbol: "feUSD", address: "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70", decimals: 18, logo: "Felix" },
  { symbol: "kHYPE", address: "0xfD739d4e423301CE9385c1fb8850539D657C296D", decimals: 18, logo: "Kinetiq" },
  { symbol: "WHYPE", address: "0x5555555555555555555555555555555555555555", decimals: 18, logo: "HYPE" },
  { symbol: "UBTC", address: "0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463", decimals: 8, logo: "BTC" },
  { symbol: "UETH", address: "0xBe6727B535545C67d5cAa73dEa54865B92CF7907", decimals: 18, logo: "ETH" }
];
const allowed = new Set(SWAP_TOKENS.map((t) => t.address.toLowerCase()));
export const isSwapToken = (a: string) => allowed.has(a.toLowerCase());

export type RouteSummary = { tokenIn: string; amountIn: string; amountInUsd: string; tokenOut: string; amountOut: string; amountOutUsd: string; gasUsd: string; route: { pool: string; exchange: string }[][]; [k: string]: unknown };

export async function swapQuote(tokenIn: Address, tokenOut: Address, amountIn: bigint) {
  // SWAP_EXCLUDED_SOURCES (comma list) lets a fork test skip sources that need live-only state, e.g. signed-quote AMMs.
  // SWAP_INCLUDED_SOURCES is the stricter form: only these plain AMMs (fork CI uses it, since oracle-priced and
  // signed-quote sources keep appearing and revert once a fork's clock or prices drift from live).
  const ex = (process.env.SWAP_EXCLUDED_SOURCES ? `&excludedSources=${encodeURIComponent(process.env.SWAP_EXCLUDED_SOURCES)}` : "")
    + (process.env.SWAP_INCLUDED_SOURCES ? `&includedSources=${encodeURIComponent(process.env.SWAP_INCLUDED_SOURCES)}` : "");
  const u = `${BASE}/routes?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}${ex}`;
  const j = await fetch(u, { headers: HEADERS, cache: "no-store" }).then((r) => r.json());
  if (j.code !== 0 || !j.data?.routeSummary) throw new Error(j.message ?? "No route");
  return { routeSummary: j.data.routeSummary as RouteSummary, router: j.data.routerAddress as Address };
}

export async function swapBuild(routeSummary: RouteSummary, sender: Address, slippageBps: number, deadline?: number) {
  // `deadline` (unix seconds) lets a keeper tie the route to chain time rather than the aggregator's clock.
  const j = await fetch(`${BASE}/route/build`, { method: "POST", headers: HEADERS, cache: "no-store", body: JSON.stringify({ routeSummary, sender, recipient: sender, slippageTolerance: slippageBps, ...(deadline ? { deadline } : {}) }) }).then((r) => r.json());
  if (j.code !== 0 || !j.data?.data) throw new Error(j.message ?? "Could not build swap");
  return { to: j.data.routerAddress as Address, data: j.data.data as `0x${string}`, value: j.data.transactionValue as string, amountOut: j.data.amountOut as string };
}
