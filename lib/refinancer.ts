import { createWalletClient, http, type Address, type Hex, type PublicClient } from "viem";
import { gasGuard } from "./gasGuard";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { MORPHO, REFINANCER, morphoAbi, oracleAbi, refinancerAbi, toParams, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { eachLimit, memo } from "./keeperPool";

/**
 * Auto-refinance keeper. Borrowers approve a set of Morpho markets and two limits on AmphoraRefinancer; every 30
 * minutes the keeper finds the market each loan sits in, asks every other approved market's IRM what it would charge
 * with this debt added, and moves the loan to the cheapest one that clears the borrower's gap and LTV limit.
 */
const LIST = "refinance/users-v1.json";
const SEC_YEAR = 365 * 86_400;
const apr = (perSec: bigint) => (Number(perSec) / 1e18) * SEC_YEAR;

export async function readRefinancers(): Promise<string[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as string[]) : []; } catch { return []; }
}

export async function registerRefinancer(user: Address, client: PublicClient = evm as unknown as PublicClient) {
  if (!REFINANCER || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Auto-refinance is not live yet." };
  const r = await client.readContract({ address: REFINANCER, abi: refinancerAbi, functionName: "rules", args: [user] });
  if (!r[2]) return { error: "No auto-refinance rule set on-chain for this wallet." };
  const list = await readRefinancers();
  const key = user.toLowerCase();
  if (!list.includes(key)) {
    if (list.length >= 5000) return { error: "Watch list is full." };
    await put(LIST, JSON.stringify([...list, key]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  }
  return { ok: true };
}

export type Move = { user: Address; src: MorphoMarket; dst: MorphoMarket; debt: bigint; fromApr: number; toApr: number; ltvAfter: number };

export async function findMoves(client: PublicClient = evm as unknown as PublicClient, users?: Address[], refinancer: Address | "" = REFINANCER): Promise<Move[]> {
  if (!refinancer) return [];
  const list = users ?? ((await readRefinancers()) as Address[]);
  if (!list.length) return [];
  const mk = new Map((await morphoMarkets()).map((m) => [m.id.toLowerCase(), m]));
  const out: Move[] = [];
  // Rules of every wallet in one multicall per 100; only wallets with auto-refinance on are checked, 6 at a time.
  const rules = new Map<Address, readonly [number, number, boolean]>();
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const res = await client.multicall({ allowFailure: true, contracts: chunk.map((u) => ({ address: refinancer, abi: refinancerAbi, functionName: "rules", args: [u] }) as const) });
    chunk.forEach((u, j) => { if (res[j].status === "success") rules.set(u, res[j].result as never); });
  }
  const marketState = memo();
  await eachLimit(list.filter((u) => rules.get(u)?.[2]), 6, async (user) => {
    try {
      const rule = rules.get(user)!;
      const ids = await client.readContract({ address: refinancer, abi: refinancerAbi, functionName: "marketsOf", args: [user] });
      const markets = ids.map((i) => mk.get(i.toLowerCase())).filter((m): m is MorphoMarket => !!m);
      const pos = await client.multicall({ allowFailure: true, contracts: markets.map((m) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [m.id as Hex, user] as const })) });
      const i = pos.findIndex((p) => p.status === "success" && (p.result as readonly bigint[])[1] > 0n);
      if (i < 0) return;
      const src = markets[i];
      const [, shares, coll] = pos[i].result as readonly [bigint, bigint, bigint];
      const st = (await marketState(src.id, () => client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [src.id as Hex] }))) as readonly bigint[];
      const debt = (shares * (st[2] + 1n) + (st[3] + 1000000n) - 1n) / (st[3] + 1000000n);
      const others = markets.filter((m) => m.id !== src.id && m.loan.address.toLowerCase() === src.loan.address.toLowerCase() && m.collateral.address.toLowerCase() === src.collateral.address.toLowerCase());
      if (!others.length) return;
      const [now, ...after] = await client.multicall({ allowFailure: true, contracts: [src, ...others].map((m, j) => ({ address: refinancer, abi: refinancerAbi, functionName: "rateWith" as const, args: [toParams(m.params), j === 0 ? 0n : debt] as const })) });
      const px = await client.multicall({ allowFailure: true, contracts: others.map((m) => ({ address: m.params.oracle, abi: oracleAbi, functionName: "price" as const })) });
      if (now.status !== "success") return;
      const gap = (BigInt(rule[0]) * 10n ** 14n) / BigInt(SEC_YEAR);
      let best: Move | null = null;
      others.forEach((d, j) => {
        if (after[j].status !== "success" || px[j].status !== "success") return;
        const rd = after[j].result as bigint;
        if (rd + gap > (now.result as bigint)) return;
        const value = (coll * (px[j].result as bigint)) / 10n ** 36n;
        const ltv = value ? Number((debt * 10_000n) / value) / 1e4 : 9;
        if (ltv * 1e4 > rule[1] || ltv >= d.lltv - 0.005) return;
        if (!best || apr(rd) < best.toApr) best = { user, src, dst: d, debt, fromApr: apr(now.result as bigint), toApr: apr(rd), ltvAfter: ltv };
      });
      if (best) out.push(best);
    } catch { /* skip this wallet this round */ }
  });
  return out;
}

export async function runRefinancer(opts: { client?: PublicClient; send?: boolean; users?: Address[]; refinancer?: Address; key?: Hex } = {}) {
  const refinancer = opts.refinancer ?? (REFINANCER || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!refinancer || !key) return { skipped: "auto-refinance not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const moves = await findMoves(client, opts.users, refinancer);
  const results: { user: string; from: string; to: string; fromApr: number; toApr: number; status: string; hash?: string }[] = [];
  for (const m of moves.slice(0, 10)) {
    const base = { user: m.user, from: m.src.id, to: m.dst.id, fromApr: m.fromApr, toApr: m.toApr };
    try {
      const args = [toParams(m.src.params), toParams(m.dst.params), m.user] as const;
      const sim = await client.simulateContract({ account, address: refinancer, abi: refinancerAbi, functionName: "refinance", args });
      if (!opts.send) { results.push({ ...base, status: "simulated" }); continue; }
      const est = await client.estimateContractGas({ account, address: refinancer, abi: refinancerAbi, functionName: "refinance", args });
      const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
      const hash = await wallet.writeContract({ ...sim.request, gas: (est * 14n) / 10n });
      const rc = await client.waitForTransactionReceipt({ hash });
      results.push({ ...base, status: rc.status, hash });
    } catch (e) {
      results.push({ ...base, status: `failed: ${String((e as Error).message).slice(0, 120)}` });
    }
  }
  return { candidates: moves.length, results };
}
