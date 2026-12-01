import type { PublicClient } from "viem";

/**
 * Gas ceiling for keeper jobs that can wait (refinancing, auto-yield, rate orders, curation, Felix rate moves).
 * HyperEVM gas normally sits near 0.1 gwei; during a spike these jobs pause until it settles, since a saving of a few
 * basis points is not worth an expensive transaction. Jobs that protect a loan (protect, stops, guards, pre-liquidation,
 * liquidation) never call this: they go through at any price.
 */
export const KEEPER_MAX_GWEI = Number(process.env.KEEPER_MAX_GWEI ?? 2);

/** Null when gas is fine to send at; otherwise a short "skipped" reason. A failed read does not block the job. */
export async function gasGuard(client: PublicClient, maxGwei = KEEPER_MAX_GWEI): Promise<string | null> {
  const price = await client.getGasPrice().catch(() => null);
  if (price == null || !(maxGwei > 0)) return null;
  const gwei = Number(price) / 1e9;
  return gwei > maxGwei ? `gas ${gwei.toFixed(2)} gwei is above the ${maxGwei} gwei ceiling for jobs that can wait` : null;
}
