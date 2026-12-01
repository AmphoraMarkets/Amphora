import { createWalletClient, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { gasGuard } from "./gasGuard";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { AUTO_YIELD, autoYieldAbi, type MorphoVault } from "./morpho";
import { morphoVaults } from "./morphoApi";
import { logAction } from "./keeperLog";
import { canaryAllows } from "./killSwitch";

/**
 * Keeper for AmphoraAutoYield.
 *  - Auto-yield: for each lender who listed vaults, if a listed vault (same asset) pays at least their minimum gap
 *    more than the one they are in, move them there (the contract allows one move per cooldown).
 *  - Auto-repay: for each lender with a repay plan, when the yield above their baseline reaches their minimum and the
 *    interval has passed, use it to repay their loan.
 */
const LIST = "auto-yield/v1.json";
export type YieldItem = { user: Address; asset: Address; minGapPts: number; repay?: boolean };
const shareAbi = parseAbi(["function balanceOf(address) view returns (uint256)", "function convertToAssets(uint256) view returns (uint256)"]);

export async function readYieldUsers(): Promise<YieldItem[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as YieldItem[]) : []; } catch { return []; }
}
export async function registerYield(it: YieldItem) {
  if (!AUTO_YIELD || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Not live yet." };
  const list = (await readYieldUsers()).filter((x) => !(x.user.toLowerCase() === it.user.toLowerCase() && x.asset.toLowerCase() === it.asset.toLowerCase()));
  if (list.length >= 5000) return { error: "List is full." };
  const prev = (await readYieldUsers()).find((x) => x.user.toLowerCase() === it.user.toLowerCase() && x.asset.toLowerCase() === it.asset.toLowerCase());
  await put(LIST, JSON.stringify([...list, { ...prev, ...it }]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { ok: true };
}

export async function runAutoYield(opts: { client?: PublicClient; send?: boolean; items?: YieldItem[]; contract?: Address; key?: Hex; vaults?: MorphoVault[] } = {}) {
  const ay = opts.contract ?? (AUTO_YIELD || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!ay || !key) return { skipped: "Auto-yield not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const items = opts.items ?? (await readYieldUsers());
  const vaults = opts.vaults ?? (await morphoVaults().catch(() => []));
  const nowTs = Number((await client.getBlock()).timestamp);
  const results: { user: string; job: string; status: string }[] = [];
  const send = async (functionName: "rebalance" | "harvestToRepay", args: readonly unknown[]) => {
    const sim = await client.simulateContract({ account, address: ay, abi: autoYieldAbi, functionName, args: args as never });
    if (!opts.send) return "simulated";
    const est = await client.estimateContractGas({ account, address: ay, abi: autoYieldAbi, functionName, args: args as never });
    const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
    const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
    return (await client.waitForTransactionReceipt({ hash })).status + ` ${hash}`;
  };
  // Both settings of every wallet in one multicall per 50; wallets with nothing due skip the rest.
  const cfgs = new Map<YieldItem, { y: readonly bigint[]; r: readonly (bigint | number)[] }>();
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50);
    const res = await client.multicall({ allowFailure: true, contracts: chunk.flatMap((it) => [
      { address: ay, abi: autoYieldAbi, functionName: "yieldCfg", args: [it.user] },
      { address: ay, abi: autoYieldAbi, functionName: "repayCfg", args: [it.user] }
    ] as const) });
    chunk.forEach((it, j) => {
      const y = res[2 * j], r = res[2 * j + 1];
      if (y.status === "success" && r.status === "success") cfgs.set(it, { y: y.result as never, r: r.result as never });
      else results.push({ user: it.user, job: "check", status: "error: read" });
    });
  }
  const yieldDue = (y: readonly bigint[]) => Number(y[0]) > 0 && nowTs >= Number(y[1]) + Number(y[0]);
  const repayDue = (r: readonly (bigint | number)[]) => Number(r[5]) !== 0 && nowTs >= Number(r[4]) + Number(r[3]);
  for (const it of items.filter((x) => { const c = cfgs.get(x); return c && (yieldDue(c.y) || repayDue(c.r)); })) {
    try {
      if (!(await canaryAllows(it.user))) { results.push({ user: it.user, job: "check", status: "skipped: canary phase, this wallet is not on the test list" }); continue; }
      // 1. Auto-yield.
      const cfg = cfgs.get(it)!.y;
      const same = vaults.filter((v) => v.asset.address.toLowerCase() === it.asset.toLowerCase());
      const listed = (await Promise.all(same.map(async (v) => ({ v, ok: await client.readContract({ address: ay, abi: autoYieldAbi, functionName: "allowedVault", args: [it.user, v.address] }) })))).filter((x) => x.ok).map((x) => x.v);
      if (listed.length > 1 && Number(cfg[0]) > 0 && nowTs >= Number(cfg[1]) + Number(cfg[0])) {
        const held = (await Promise.all(listed.map(async (v) => ({ v, sh: await client.readContract({ address: v.address, abi: shareAbi, functionName: "balanceOf", args: [it.user] }) })))).filter((x) => x.sh > 0n).sort((a, b) => a.v.apy - b.v.apy);
        const from = held[0];
        const best = [...listed].filter((v) => (v.liquidShare ?? 1) > 0.05).sort((a, b) => b.apy - a.apy)[0];
        if (from && best && best.address !== from.v.address && best.apy - from.v.apy >= it.minGapPts) {
          let st: string;
          try { st = await send("rebalance", [it.user, from.v.address, best.address, 0n]); } catch (e) { st = `not now: ${String((e as Error).message).slice(0, 80)}`; }
          results.push({ user: it.user, job: `move ${from.v.name} (${from.v.apy.toFixed(2)}%) → ${best.name} (${best.apy.toFixed(2)}%)`, status: st });
          if (opts.send) await logAction(it.user, "autoYield", `Auto-yield: moved your deposit from ${from.v.name} to ${best.name}`, st);
        }
      }
      // 2. Auto-repay.
      const rc = cfgs.get(it)!.r as readonly [bigint, bigint, bigint, bigint, bigint, number];
      if (rc[5] !== 0 && nowTs >= Number(rc[4]) + Number(rc[3])) {
        const h = await client.readContract({ address: ay, abi: autoYieldAbi, functionName: "harvestable", args: [it.user] });
        if (h > 0n && h >= rc[2]) {
          let st: string;
          try { st = await send("harvestToRepay", [it.user]); } catch (e) { st = `not now: ${String((e as Error).message).slice(0, 80)}`; }
          results.push({ user: it.user, job: `repay with ${h} of yield`, status: st });
          if (opts.send) await logAction(it.user, "autoYield", "Auto-repay: used your vault's yield to repay your loan", st);
        }
      }
    } catch (e) { results.push({ user: it.user, job: "check", status: `error: ${String((e as Error).message).slice(0, 80)}` }); }
  }
  return { checked: items.length, results };
}
