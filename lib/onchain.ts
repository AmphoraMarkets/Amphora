import { createPublicClient, http } from "viem";
import { hyperEvm } from "./chains";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, dataProviderAbi } from "./aave";

export const evm = createPublicClient({ chain: hyperEvm, transport: http() });

export type ReserveStatus = { open: boolean; reason?: string };
let memo: { at: number; map: Map<string, ReserveStatus> } | null = null;

/** Whether each lender/asset reserve can take new supply and borrows right now (not frozen, paused or disabled). */
export async function reserveStatuses(): Promise<Map<string, ReserveStatus>> {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.map;
  const map = new Map<string, ReserveStatus>();
  const jobs: Promise<void>[] = [];
  for (const [id, m] of Object.entries(AAVE_MARKETS)) {
    const tokens = [...Object.entries(COLLATERAL_TOKENS).map(([k, t]) => [k, t, "collateral"] as const), ...Object.entries(BORROW_TOKENS).map(([k, t]) => [k, t, "borrow"] as const)];
    for (const [key, t, role] of tokens) {
      jobs.push((async () => {
        try {
          const [cfg, paused] = await Promise.all([
            evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [t.address] }),
            evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getPaused", args: [t.address] }).catch(() => false)
          ]);
          const [, , , , , canCollateral, canBorrow, , active, frozen] = cfg;
          const reason = !active ? "inactive" : paused ? "paused" : frozen ? "frozen" : role === "collateral" && !canCollateral ? "not collateral" : role === "borrow" && !canBorrow ? "borrowing off" : undefined;
          map.set(`${id}:${role}:${key}`, { open: !reason, reason });
        } catch {
          map.set(`${id}:${role}:${key}`, { open: false, reason: "not listed" });
        }
      })());
    }
  }
  await Promise.all(jobs);
  memo = { at: Date.now(), map };
  return map;
}
