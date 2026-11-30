/**
 * Sizing for a debt swap: how much of the new debt token to borrow so that, sold on KyberSwap, it repays the whole old
 * debt. KyberSwap quotes exact-in, so quote old → new for the debt to get a first size, add a cushion, then quote and
 * build new → old for that size and check it covers the debt after slippage; widen once if it does not.
 * `quote(tokenIn, tokenOut, amountIn)` returns the expected output; `build(...)` returns router calldata and output.
 */
export type Quote = (tokenIn: string, tokenOut: string, amountIn: bigint) => Promise<bigint>;
export type Build = (tokenIn: string, tokenOut: string, amountIn: bigint, slippageBps: number) => Promise<{ data: `0x${string}`; amountOut: bigint }>;

export async function sizeDebtSwap(oldToken: string, newToken: string, oldDebt: bigint, quote: Quote, build: Build, slippageBps = 50) {
  // Interest keeps accruing between the read and the transaction: cover 0.05% more than today's debt.
  const owed = (oldDebt * 10_005n) / 10_000n + 1n;
  const first = await quote(oldToken, newToken, owed);
  let cushion = BigInt(slippageBps + 10);
  for (let i = 0; i < 3; i++) {
    const maxBorrow = (first * (10_000n + cushion)) / 10_000n;
    const b = await build(newToken, oldToken, maxBorrow, slippageBps);
    const floor = (b.amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
    if (floor >= owed) return { maxBorrow, swapData: b.data, expectedOut: b.amountOut, owed, costBps: Number(((maxBorrow - first) * 10_000n) / (first || 1n)) };
    cushion += BigInt(slippageBps + 20);
  }
  throw new Error("No route covers the old debt within slippage");
}
