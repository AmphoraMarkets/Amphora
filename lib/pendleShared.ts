import type { Address } from "viem";

export const NATIVE: Address = "0x0000000000000000000000000000000000000000";
export type PendleMarket = { name: string; market: Address; pt: Address; underlying: Address; expiry: string; fixedApy: number; liquidityUsd: number };
export type PendleQuote = { to: Address; data: `0x${string}`; value: string; out: string; priceImpact: number; approvals: { token: Address; amount: string }[] };
