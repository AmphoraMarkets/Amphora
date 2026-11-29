import type { Address } from "viem";

/** Builds a KyberSwap route (via Amphora's API proxy) ready to send from the user's wallet. */
export async function swapTx(tokenIn: Address, tokenOut: Address, amountIn: bigint, sender: Address, slippageBps = 50) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps }) }).then((r) => r.json());
  if (!b.data) throw new Error(b.error ?? "Could not build swap");
  return b as { to: Address; data: `0x${string}`; value: string };
}
