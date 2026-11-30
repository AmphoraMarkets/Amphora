import { createWalletClient, http, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { MORPHO, PROTECTOR, morphoAbi, oracleAbi, protectorAbi, toParams, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { swapBuild, swapQuote } from "./swap";
import { launchGuard } from "./killSwitch";

/**
 * Auto-protect keeper. Borrowers set a trigger and target LTV on AmphoraProtector (on-chain) and register the loan
 * here so the keeper knows to watch it. Every 5 minutes, loans at or above their trigger are brought back to their
 * target by selling just enough collateral; the contract itself checks trigger, target band and slippage.
 */
const LIST = "protect/loans-v1.json";
const ORACLE = 10n ** 36n;

export async function readProtected(): Promise<string[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as string[]) : []; } catch { return []; }
}

/** Adds a loan to the watch list after checking on-chain that protection is really set for it. */
export async function registerProtected(user: Address, market: Hex, client: PublicClient = evm as unknown as PublicClient) {
  if (!PROTECTOR || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Auto-protect is not live yet." };
  const c = await client.readContract({ address: PROTECTOR, abi: protectorAbi, functionName: "configs", args: [user, market] });
  if (!c[3]) return { error: "No protection set on-chain for this loan." };
  const list = await readProtected();
  const key = `${market.toLowerCase()}:${user.toLowerCase()}`;
  if (!list.includes(key)) {
    if (list.length >= 5000) return { error: "Watch list is full." };
    await put(LIST, JSON.stringify([...list, key]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  }
  return { ok: true };
}

export type ProtectCandidate = { market: MorphoMarket; user: Address; ltv: number; trigger: number; target: number; slippage: number; debt: bigint; coll: bigint; price: bigint };

export async function findProtect(client: PublicClient = evm as unknown as PublicClient, pairs?: { id: Hex; user: Address }[], protector: Address | "" = PROTECTOR): Promise<ProtectCandidate[]> {
  if (!protector) return [];
  const list = pairs ?? (await readProtected()).map((k) => { const [id, user] = k.split(":"); return { id: id as Hex, user: user as Address }; });
  if (!list.length) return [];
  const mk = new Map((await morphoMarkets()).map((m) => [m.id.toLowerCase(), m]));
  const live = list.filter((p) => mk.has(p.id.toLowerCase()));
  const [cfg, pos, st, px] = await Promise.all([
    client.multicall({ allowFailure: true, contracts: live.map((p) => ({ address: protector, abi: protectorAbi, functionName: "configs" as const, args: [p.user, p.id] as const })) }),
    client.multicall({ allowFailure: true, contracts: live.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [p.id, p.user] as const })) }),
    client.multicall({ allowFailure: true, contracts: live.map((p) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [p.id] as const })) }),
    client.multicall({ allowFailure: true, contracts: live.map((p) => ({ address: mk.get(p.id.toLowerCase())!.params.oracle, abi: oracleAbi, functionName: "price" as const })) })
  ]);
  const out: ProtectCandidate[] = [];
  live.forEach((p, i) => {
    if (cfg[i].status !== "success" || pos[i].status !== "success" || st[i].status !== "success" || px[i].status !== "success") return;
    const [trig, targ, slip, active] = cfg[i].result as readonly [number, number, number, boolean];
    if (!active) return;
    const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
    const s = st[i].result as readonly bigint[];
    const price = px[i].result as bigint;
    if (!shares || !coll) return;
    const debt = (shares * (s[2] + 1n) + (s[3] + 1000000n) - 1n) / (s[3] + 1000000n);
    const value = (coll * price) / ORACLE;
    if (!value) return;
    const ltv = Number((debt * 10_000n) / value) / 1e4;
    if (ltv * 1e4 < trig) return;
    out.push({ market: mk.get(p.id.toLowerCase())!, user: p.user, ltv, trigger: trig / 1e4, target: targ / 1e4, slippage: slip / 1e4, debt, coll, price });
  });
  return out;
}

/**
 * Collateral to sell so that (debt − proceeds) / ((coll − sold) × price) lands on the target, given the swap's
 * discount to the oracle price. Re-quoted once with the discount the router actually offers.
 */
export async function sizeProtect(c: ProtectCandidate, protector: Address, slippageBps = 50) {
  const t = c.target, p = Number(c.price) / 1e36; // loan units per collateral unit
  const D = Number(c.debt), C = Number(c.coll);
  let disc = 0.005, w = 0n, out = 0n, data: Hex = "0x";
  for (let i = 0; i < 2; i++) {
    const wf = (D - t * C * p) / (p * (1 - disc - t));
    w = BigInt(Math.max(0, Math.floor(Math.min(wf, C * 0.98))));
    if (!w) break;
    const { routeSummary } = await swapQuote(c.market.params.collateralToken, c.market.params.loanToken, w);
    const tx = await swapBuild(routeSummary, protector, slippageBps);
    out = BigInt(tx.amountOut); data = tx.data as Hex;
    disc = Math.max(0, 1 - Number(out) / (Number(w) * p));
  }
  // Flash-repay a little under the quoted proceeds; whatever the swap returns beyond it repays more debt.
  const repay = (out * 9_950n) / 10_000n;
  return { withdraw: w, repay, out, discount: disc, swap: data };
}

export async function runProtector(opts: { client?: PublicClient; send?: boolean; pairs?: { id: Hex; user: Address }[]; protector?: Address; key?: Hex } = {}) {
  const protector = opts.protector ?? (PROTECTOR || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!protector || !key) return { skipped: "auto-protect not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  const account = privateKeyToAccount(key);
  const cands = await findProtect(client, opts.pairs, protector);
  const results: { user: string; market: string; ltv: number; status: string; hash?: string }[] = [];
  for (const c of cands.slice(0, 5)) {
    try {
      const lim = await launchGuard(c.user, (Number(c.debt) / 10 ** c.market.loan.decimals) * (c.market.loan.priceUsd || 1)); // guarded launch
      if (lim) { results.push({ user: c.user, market: c.market.id, ltv: c.ltv, status: lim }); continue; }
      const s = await sizeProtect(c, protector);
      if (s.discount > c.slippage) { results.push({ user: c.user, market: c.market.id, ltv: c.ltv, status: `swap ${(s.discount * 100).toFixed(2)}% under oracle, above the user's ${(c.slippage * 100).toFixed(2)}%` }); continue; }
      const args = [toParams(c.market.params), c.user, s.repay, s.withdraw, s.swap] as const;
      const sim = await client.simulateContract({ account, address: protector, abi: protectorAbi, functionName: "protect", args });
      if (!opts.send) { results.push({ user: c.user, market: c.market.id, ltv: c.ltv, status: "simulated" }); continue; }
      const est = await client.estimateContractGas({ account, address: protector, abi: protectorAbi, functionName: "protect", args });
      const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
      const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
      const rc = await client.waitForTransactionReceipt({ hash });
      results.push({ user: c.user, market: c.market.id, ltv: c.ltv, status: rc.status, hash });
    } catch (e) {
      results.push({ user: c.user, market: c.market.id, ltv: c.ltv, status: `failed: ${String((e as Error).message).slice(0, process.env.KEEPER_DEBUG ? 4000 : 120)}` });
    }
  }
  return { candidates: cands.length, results };
}
