import { createWalletClient, formatUnits, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { gasGuard } from "./gasGuard";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { evm } from "./onchain";
import { FELIX, FELIX_MIN_RATE, delegateAbi, hintHelpersAbi, troveManagerAbi, type FelixBranch } from "./felix";
export { delegateAbi };

/**
 * Felix redemptions. Anyone can swap feUSD for collateral at face value, and Felix takes that collateral from the
 * troves paying the lowest interest first. So a trove's redemption risk is how much feUSD debt sits at lower rates
 * ("in front" of it): the less in front, the sooner it gets redeemed. Auto-rate: the borrower makes Amphora's keeper
 * the trove's interest delegate (a Liquity V2 feature, bounded by the min/max rate the borrower sets on-chain), and
 * the keeper keeps a chosen share of the branch's debt in front, raising the rate when it gets thin and lowering it
 * when it is paying for far more cover than needed (at most once a week, to avoid Felix's early-adjustment fee).
 */
const tmIds = parseAbi(["function getTroveIdsCount() view returns (uint256)", "function getTroveFromTroveIdsArray(uint256 index) view returns (uint256)"]);


export type QueueTrove = { id: string; rate: number; debt: number; lastAdj: number };
export type Queue = { branch: FelixBranch; troves: QueueTrove[]; totalDebt: number; buckets: { rate: number; debt: number }[] };

const memo = new Map<FelixBranch, { at: number; v: Queue }>();
/** Every trove of a branch, lowest rate first (the order redemptions use). */
export async function queue(branch: FelixBranch, client: PublicClient = evm as unknown as PublicClient): Promise<Queue> {
  const m = memo.get(branch);
  if (m && Date.now() - m.at < 5 * 60_000) return m.v;
  const b = FELIX.branches[branch];
  const n = Number(await client.readContract({ address: b.tm, abi: tmIds, functionName: "getTroveIdsCount" }));
  const ids = await client.multicall({ allowFailure: false, batchSize: 4096, contracts: Array.from({ length: Math.min(n, 3000) }, (_, i) => ({ address: b.tm, abi: tmIds, functionName: "getTroveFromTroveIdsArray" as const, args: [BigInt(i)] as const })) });
  const data = await client.multicall({ allowFailure: true, batchSize: 4096, contracts: ids.map((id) => ({ address: b.tm, abi: troveManagerAbi, functionName: "getLatestTroveData" as const, args: [id] as const })) });
  const troves: QueueTrove[] = [];
  data.forEach((d, i) => {
    if (d.status !== "success") return;
    const debt = Number(formatUnits(d.result.entireDebt, 18));
    if (debt > 0) troves.push({ id: ids[i].toString(), rate: Number(formatUnits(d.result.annualInterestRate, 18)), debt, lastAdj: Number(d.result.lastInterestRateAdjTime) * 1000 });
  });
  troves.sort((a, b2) => a.rate - b2.rate);
  const totalDebt = troves.reduce((a, t) => a + t.debt, 0);
  const bk = new Map<number, number>();
  for (const t of troves) { const r = Math.round(t.rate * 200) / 200; bk.set(r, (bk.get(r) ?? 0) + t.debt); }
  const v = { branch, troves, totalDebt, buckets: [...bk.entries()].sort((a, b2) => a[0] - b2[0]).map(([rate, debt]) => ({ rate, debt })) };
  memo.set(branch, { at: Date.now(), v });
  return v;
}

/** feUSD debt that would be redeemed before a trove paying `rate` (troves at the same rate count as ahead). */
export const debtAhead = (q: Queue, rate: number, self?: string) => q.troves.filter((t) => t.id !== self && t.rate <= rate).reduce((a, t) => a + t.debt, 0);

/** The lowest rate that keeps at least `share` of the branch's other debt in front, rounded up to 0.1%. */
export function rateFor(q: Queue, share: number, self?: string) {
  const others = q.troves.filter((t) => t.id !== self);
  const total = others.reduce((a, t) => a + t.debt, 0);
  let acc = 0;
  for (const t of others) { acc += t.debt; if (acc >= total * share) return Math.max(FELIX_MIN_RATE, Math.ceil((t.rate + 0.001) * 1000) / 1000); }
  return Math.max(FELIX_MIN_RATE, Math.ceil(((others.at(-1)?.rate ?? FELIX_MIN_RATE) + 0.001) * 1000) / 1000);
}

export type TroveRisk = { branch: FelixBranch; id: string; rate: number; debt: number; ahead: number; aheadShare: number; rank: number; of: number; level: "high" | "medium" | "low"; suggest: { share: number; rate: number }[] };
export async function troveRisk(branch: FelixBranch, id: string): Promise<TroveRisk | null> {
  const q = await queue(branch);
  const t = q.troves.find((x) => x.id === id);
  if (!t) return null;
  const ahead = debtAhead(q, t.rate, id);
  const others = q.totalDebt - t.debt || 1;
  const share = ahead / others;
  return { branch, id, rate: t.rate, debt: t.debt, ahead, aheadShare: share, rank: q.troves.findIndex((x) => x.id === id) + 1, of: q.troves.length, level: share < 0.05 ? "high" : share < 0.15 ? "medium" : "low", suggest: [0.1, 0.2, 0.3].map((s) => ({ share: s, rate: rateFor(q, s, id) })) };
}

// ---- auto-rate keeper ---------------------------------------------------------------------------------------------
export type AutoRate = { branch: FelixBranch; id: string; targetShare: number };
const LIST = "felix/auto-rate-v1.json";
const WEEK = 7 * 86_400_000;
async function readAuto(): Promise<AutoRate[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as AutoRate[]) : []; } catch { return []; }
}
export const keeperAddress = () => { const k = process.env.KEEPER_PRIVATE_KEY as Hex | undefined; return k ? privateKeyToAccount(k).address : null; };

/** Registers a trove after checking on-chain that Amphora's keeper is its interest delegate. */
export async function registerAuto(a: AutoRate, client: PublicClient = evm as unknown as PublicClient) {
  const keeper = keeperAddress();
  if (!keeper || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Auto-rate is not live yet." };
  const d = await client.readContract({ address: FELIX.branches[a.branch].bo, abi: delegateAbi, functionName: "getInterestIndividualDelegateOf", args: [BigInt(a.id)] });
  if (d.account.toLowerCase() !== keeper.toLowerCase()) return { error: "Amphora is not this trove's interest delegate yet." };
  const list = (await readAuto()).filter((x) => !(x.branch === a.branch && x.id === a.id));
  if (list.length >= 3000) return { error: "List is full." };
  const share = Math.min(0.6, Math.max(0.03, a.targetShare));
  await put(LIST, JSON.stringify([...list, { branch: a.branch, id: a.id, targetShare: share }]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { ok: true };
}

export async function runAutoRate(opts: { send?: boolean; client?: PublicClient } = {}) {
  const key = process.env.KEEPER_PRIVATE_KEY as Hex | undefined;
  if (!key) return { skipped: "keeper not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const list = await readAuto();
  const results: { branch: string; id: string; from: number; to?: number; status: string }[] = [];
  for (const a of list.slice(0, 200)) {
    try {
      const b = FELIX.branches[a.branch];
      const [q, d] = await Promise.all([queue(a.branch, client), client.readContract({ address: b.bo, abi: delegateAbi, functionName: "getInterestIndividualDelegateOf", args: [BigInt(a.id)] })]);
      if (d.account.toLowerCase() !== account.address.toLowerCase()) continue; // the borrower removed us
      const t = q.troves.find((x) => x.id === a.id);
      if (!t) continue;
      const share = debtAhead(q, t.rate, a.id) / Math.max(1, q.totalDebt - t.debt);
      const min = Number(d.minInterestRate) / 1e18, max = Number(d.maxInterestRate) / 1e18;
      const want = Math.min(max, Math.max(min, rateFor(q, a.targetShare, a.id)));
      const danger = share < a.targetShare * 0.6, overpaying = share > a.targetShare * 2.5 && Date.now() - t.lastAdj > WEEK;
      if (!(danger || overpaying) || Math.abs(want - t.rate) < 0.001) continue;
      const newRate = BigInt(Math.round(want * 1e6)) * 10n ** 12n;
      const fee = await client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictAdjustInterestRateUpfrontFee", args: [b.collIndex, BigInt(a.id), newRate] });
      if (fee > 0n && !danger) continue; // only pay the early-adjustment fee to get out of danger
      const args = [BigInt(a.id), newRate, 0n, 0n, (fee * 105n) / 100n + 1n] as const;
      if (!opts.send) { results.push({ branch: a.branch, id: a.id, from: t.rate, to: want, status: "would adjust" }); continue; }
      const sim = await client.simulateContract({ account, address: b.bo, abi: delegateAbi, functionName: "adjustTroveInterestRate", args });
      const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 120_000 }) });
      const hash = await wallet.writeContract(sim.request);
      const rc = await client.waitForTransactionReceipt({ hash });
      memo.delete(a.branch);
      results.push({ branch: a.branch, id: a.id, from: t.rate, to: want, status: rc.status });
    } catch (e) { results.push({ branch: a.branch, id: a.id, from: 0, status: `failed: ${String((e as Error).message).slice(0, 100)}` }); }
  }
  return { watched: list.length, results };
}
