import { createWalletClient, http, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { FELIX, FELIX_GUARD, FELIX_MIN_DEBT, felixGuardAbi, type FelixBranch } from "./felix";
import { swapBuild, swapQuote } from "./swap";
import { logAction } from "./keeperLog";
import { launchGuard } from "./killSwitch";

/**
 * Keeper for AmphoraFelixGuard. Every 5 minutes, for each registered trove: if its collateral ratio is at or under the
 * trigger, repay part of the debt with part of the collateral back to the target; if the branch price crossed the
 * stop or take price, close the trove. Both run on a Morpho USDC flash loan: USDC → feUSD to repay, collateral → USDC
 * to pay the flash loan back.
 */
const LIST = "felix-guard/v1.json";
export const USDC: Address = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
type Item = { owner: Address; branch: FelixBranch; troveId: string };

export async function readFelixGuards(): Promise<Item[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Item[]) : []; } catch { return []; }
}
export async function registerFelixGuard(it: Item, client: PublicClient = evm as unknown as PublicClient) {
  if (!FELIX_GUARD || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Not live yet." };
  const b = FELIX.branches[it.branch];
  if (!b) return { error: "Unknown branch." };
  const g = await client.readContract({ address: FELIX_GUARD, abi: felixGuardAbi, functionName: "guards", args: [b.collIndex, BigInt(it.troveId)] });
  if (!g[6] || g[0].toLowerCase() !== it.owner.toLowerCase()) return { error: "No guard set on-chain for this trove." };
  const list = (await readFelixGuards()).filter((x) => !(x.branch === it.branch && x.troveId === it.troveId));
  if (list.length >= 5000) return { error: "List is full." };
  await put(LIST, JSON.stringify([...list, it]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { ok: true };
}

const quote = async (tin: Address, tout: Address, amt: bigint) => (await swapQuote(tin, tout, amt)).routeSummary;

export async function runFelixGuard(opts: { client?: PublicClient; send?: boolean; items?: Item[]; guard?: Address; key?: Hex } = {}) {
  const guard = opts.guard ?? (FELIX_GUARD || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!guard || !key) return { skipped: "Felix guard not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  const account = privateKeyToAccount(key);
  const items = opts.items ?? (await readFelixGuards());
  const results: { troveId: string; branch: string; action: string; status: string }[] = [];
  const send = async (functionName: "protect" | "close", args: readonly unknown[]) => {
    const sim = await client.simulateContract({ account, address: guard, abi: felixGuardAbi, functionName, args: args as never });
    if (!opts.send) return "simulated";
    const est = await client.estimateContractGas({ account, address: guard, abi: felixGuardAbi, functionName, args: args as never });
    const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
    const cap = 15_000_000n; // HyperEVM big blocks cap a transaction near 16.7M gas
    const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n > cap ? (est > cap ? est : cap) : (est * 14n) / 10n });
    console.log(`  ${functionName} gas estimate ${est}`);
    return (await client.waitForTransactionReceipt({ hash })).status + ` ${hash}`;
  };
  // One multicall per 100 troves reads every guard; only active ones get the full check below.
  const known = items.filter((it) => FELIX.branches[it.branch]);
  const guards = new Map<Item, readonly [Address, bigint, bigint, bigint, bigint, number, boolean]>();
  for (let i = 0; i < known.length; i += 100) {
    const chunk = known.slice(i, i + 100);
    const res = await client.multicall({ allowFailure: true, contracts: chunk.map((it) => ({ address: guard, abi: felixGuardAbi, functionName: "guards", args: [FELIX.branches[it.branch].collIndex, BigInt(it.troveId)] }) as const) });
    chunk.forEach((it, j) => { const r = res[j]; if (r.status === "success") guards.set(it, r.result as never); else results.push({ troveId: it.troveId, branch: it.branch, action: "check", status: "error: read" }); });
  }
  for (const it of known.filter((x) => guards.get(x)?.[6])) {
    const b = FELIX.branches[it.branch];
    const id = BigInt(it.troveId);
    try {
      const [, trigger, target, stop, take, slip] = guards.get(it)!;
      const { result: [debt, coll, price, icr] } = await client.simulateContract({ account, address: guard, abi: felixGuardAbi, functionName: "state", args: [b.collIndex, id] });
      const P = Number(price) / 1e18, D = Number(debt) / 1e18, C = Number(coll) / 1e18;
      const due = (stop > 0n && price <= stop) || (take > 0n && price >= take) || (trigger > 0n && icr <= trigger);
      const lim = due ? await launchGuard(it.owner, D) : null; // guarded launch: feUSD debt ≈ USD
      if (lim) { results.push({ troveId: it.troveId, branch: it.branch, action: "limit", status: lim }); continue; }
      // 1. Stop / take: close the whole trove.
      if ((stop > 0n && price <= stop) || (take > 0n && price >= take)) {
        let st = "no route within slippage";
        for (const s of [50, 100, 200, 300]) {
          if (s > slip && s !== 50) break;
          try {
            // USDC → feUSD for the whole debt plus a cushion; the rest of the feUSD comes back to the owner.
            const flash = BigInt(Math.ceil(D * (1 + (s + 30) / 10_000) * 1e6));
            const tin = await swapBuild(await quote(USDC, FELIX.feUSD, flash), guard, Math.min(s, slip));
            if (BigInt(tin.amountOut) < debt) continue;
            const tout = await swapBuild(await quote(b.coll, USDC, coll), guard, Math.min(s, slip));
            st = await send("close", [b.collIndex, id, flash, tin.data, tout.data]);
            break;
          } catch (e) { st = `failed: ${String((e as Error).message).slice(0, 100)}`; }
        }
        results.push({ troveId: it.troveId, branch: it.branch, action: take > 0n && price >= take ? "take-profit" : "stop-loss", status: st });
        if (opts.send) await logAction(it.owner, "felixGuard", `${take > 0n && price >= take ? "Take-profit" : "Stop-loss"}: closed your Felix ${it.branch} trove`, st);
        continue;
      }
      // 2. Protect: repay F (USD) and sell collateral worth F·(1+disc) so (C·P − F(1+disc)) / (D − F) = target.
      if (trigger > 0n && icr <= trigger) {
        const t = Number(target) / 1e18;
        let disc = 0.006, st = "no route within slippage";
        for (let i = 0; i < 4; i++) {
          let F = (t * D - C * P) / (t - 1 - disc);
          F = Math.min(F, D - FELIX_MIN_DEBT - 1);
          if (!(F > 0)) { st = "debt already at Felix's minimum"; break; }
          const slipBps = Math.min([50, 50, 100, 200][i], slip);
          const flash = BigInt(Math.floor(F * 1e6));
          const tin = await swapBuild(await quote(USDC, FELIX.feUSD, flash), guard, slipBps);
          // Sell enough collateral to get the flash USDC back after the router's own slippage limit.
          const w = BigInt(Math.floor((F / (P * (1 - disc) * (1 - slipBps / 10_000) * 0.999)) * 1e18));
          const out = await quote(b.coll, USDC, w);
          disc = Math.max(0, 1 - Number(out.amountOut) / 1e6 / ((Number(w) / 1e18) * P));
          if (i === 0) continue;
          const tout = await swapBuild(out, guard, slipBps);
          if (BigInt(tout.amountOut) * BigInt(10_000 - slipBps) / 10_000n < flash) continue;
          try { st = await send("protect", [b.collIndex, id, flash, tin.data, w, tout.data]); break; } catch (e) { st = `failed: ${String((e as Error).message).slice(0, 100)}`; }
        }
        results.push({ troveId: it.troveId, branch: it.branch, action: "protect", status: st });
        if (opts.send) await logAction(it.owner, "felixGuard", `Auto-protect: repaid part of your Felix ${it.branch} trove`, st);
      }
    } catch (e) { results.push({ troveId: it.troveId, branch: it.branch, action: "check", status: `error: ${String((e as Error).message).slice(0, 100)}` }); }
  }
  return { checked: items.length, results };
}
