import { parseAbi, type Address } from "viem";
import { evm } from "./onchain";

/**
 * Pendle principal tokens (PT) on HyperEVM: buy a PT at a discount and it is worth 1 unit of the accounting asset
 * (HYPE for HYPE liquid-staking markets) at maturity, so the yield is fixed at purchase. Routing comes from Pendle's API.
 */
const API = "https://api-v2.pendle.finance/core";
import { NATIVE, type PendleMarket, type PendleQuote } from "./pendleShared";
export { NATIVE };

let memo: { at: number; v: PendleMarket[] } | null = null;
export async function pendleMarkets(): Promise<PendleMarket[]> {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.v;
  const r = await fetch(`${API}/v1/999/markets/active`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  const j = (await r.json()) as { markets: { name: string; address: Address; expiry: string; pt: string; underlyingAsset: string; details: { liquidity: number; impliedApy: number } }[] };
  const strip = (s: string) => s.split("-")[1] as Address;
  const v = j.markets
    .filter((m) => m.details.liquidity >= 50_000 && new Date(m.expiry).getTime() > Date.now() + 3 * 86400_000)
    .map((m) => ({ name: m.name, market: m.address, pt: strip(m.pt), underlying: strip(m.underlyingAsset), expiry: m.expiry, fixedApy: m.details.impliedApy * 100, liquidityUsd: m.details.liquidity }))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  memo = { at: Date.now(), v };
  return v;
}

const balAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
export async function ptHoldings(user: Address) {
  const ms = await pendleMarkets();
  const bals = await Promise.all(ms.map((m) => evm.readContract({ address: m.pt, abi: balAbi, functionName: "balanceOf", args: [user] }).catch(() => 0n)));
  return ms.map((m, i) => ({ market: m.market, pt: m.pt, name: m.name, expiry: m.expiry, amount: bals[i].toString() })).filter((h) => h.amount !== "0");
}

/** A ready-to-sign Pendle route (buy PT, sell PT, or redeem after maturity). */
export async function pendleQuote(p: { receiver: Address; tokenIn: Address; amountIn: string; tokenOut: Address; slippage: number }): Promise<PendleQuote> {
  const q = new URLSearchParams({ receiver: p.receiver, slippage: String(p.slippage), enableAggregator: "true", tokensIn: p.tokenIn, amountsIn: p.amountIn, tokensOut: p.tokenOut });
  const r = await fetch(`${API}/v2/sdk/999/convert?${q}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  const j = (await r.json()) as { routes?: { tx: { to: Address; data: `0x${string}`; value?: string }; outputs: { amount: string }[]; data: { priceImpact: number } }[]; requiredApprovals?: { token: Address; amount: string }[]; message?: string };
  const route = j.routes?.[0];
  if (!route) throw new Error(j.message ?? "No Pendle route for this amount");
  return { to: route.tx.to, data: route.tx.data, value: route.tx.value ?? "0", out: route.outputs[0]?.amount ?? "0", priceImpact: route.data.priceImpact, approvals: (j.requiredApprovals ?? []).filter((a) => a.token.toLowerCase() !== NATIVE) };
}
