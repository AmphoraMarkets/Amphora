import { createWalletClient, http, type Address, type Hex, type PublicClient } from "viem";
import { gasGuard } from "./gasGuard";
import { privateKeyToAccount } from "viem/accounts";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { RATE_ORDER, rateOrderAbi } from "./morpho";
import { logAction } from "./keeperLog";
import { canaryAllows } from "./killSwitch";

/**
 * Keeper for AmphoraRateOrder. Orders live on-chain; every 30 minutes each open, unexpired order is simulated and
 * filled when it goes through. The contract itself checks the rate after the borrow against the order's cap and the
 * safety margin, so a failed simulation simply means "not yet".
 */
export async function runRateOrders(opts: { client?: PublicClient; send?: boolean; contract?: Address; key?: Hex } = {}) {
  const ro = opts.contract ?? (RATE_ORDER || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!ro || !key) return { skipped: "Rate orders not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const n = Number(await client.readContract({ address: ro, abi: rateOrderAbi, functionName: "count" }));
  const now = Number((await client.getBlock()).timestamp);
  const results: { id: number; status: string }[] = [];
  for (let id = n - 1; id >= Math.max(0, n - 500); id--) {
    const o = await client.readContract({ address: ro, abi: rateOrderAbi, functionName: "orders", args: [BigInt(id)] });
    if (!o[2] || Number(o[3]) < now) continue;
    if (!(await canaryAllows(o[0] as string))) { results.push({ id, status: "skipped: canary phase" }); continue; }
    try {
      const sim = await client.simulateContract({ account, address: ro, abi: rateOrderAbi, functionName: "fill", args: [BigInt(id)] });
      if (!opts.send) { results.push({ id, status: "fillable" }); continue; }
      const est = await client.estimateContractGas({ account, address: ro, abi: rateOrderAbi, functionName: "fill", args: [BigInt(id)] });
      const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
      const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
      const st = `${(await client.waitForTransactionReceipt({ hash })).status} ${hash}`;
      results.push({ id, status: st });
      await logAction(o[0], "rateOrders", `Rate order #${id} filled: borrowed for you at your target rate`, st);
    } catch (e) { results.push({ id, status: `waiting: ${String((e as Error).message).match(/RateTooHigh|Unsafe|pull|delegation|[A-Z][a-zA-Z]+\(/)?.[0] ?? (/reverted|signature/.test(String((e as Error).message)) ? String((e as Error).message).match(/(?:reason|signature):\s*\n?([^\n]{0,40})/)?.[1]?.trim() ?? "not yet" : "not yet")}` }); }
  }
  return { open: results.length, results: results.slice(0, 50) };
}
