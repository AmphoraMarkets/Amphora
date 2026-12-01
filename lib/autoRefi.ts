import { createWalletClient, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { gasGuard } from "./gasGuard";
import { privateKeyToAccount } from "viem/accounts";
import { get, put } from "@vercel/blob";
import { hyperEvm } from "./chains";
import { borrowCapFull, evm } from "./onchain";
import { AAVE_MARKETS, reserveTokensAbi } from "./aave";
import { AUTO_REFI, MORPHO, autoRefiAbi, morphoAbi, toParams, type MarketParams, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { logAction } from "./keeperLog";
import { memo } from "./keeperPool";
import { launchGuard } from "./killSwitch";

/**
 * Keeper for AmphoraAutoRefi. A borrower opts in for one loan (where it is now, its collateral and debt token). Every
 * 30 minutes: read the loan's current rate and every other lender's rate for the same pair (HyperLend, HypurrFi,
 * Morpho markets with room), and try the cheapest first. The contract itself refuses a move that does not save the
 * borrower's minimum after the move, or that leaves the new loan too close to liquidation, so a failed simulation
 * just means "not now".
 */
const LIST = "auto-refi/v1.json";
export type RefiItem = { user: Address; coll: Address; debt: Address };
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export async function readRefiUsers(): Promise<RefiItem[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(LIST, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as RefiItem[]) : []; } catch { return []; }
}
export async function registerRefi(it: RefiItem, client: PublicClient = evm as unknown as PublicClient) {
  if (!AUTO_REFI || !process.env.BLOB_READ_WRITE_TOKEN) return { error: "Not live yet." };
  const c = await client.readContract({ address: AUTO_REFI, abi: autoRefiAbi, functionName: "cfg", args: [it.user] });
  if (!c[3]) return { error: "Auto-refinance is not on for this wallet on-chain." };
  const list = (await readRefiUsers()).filter((x) => !(x.user.toLowerCase() === it.user.toLowerCase() && x.coll.toLowerCase() === it.coll.toLowerCase() && x.debt.toLowerCase() === it.debt.toLowerCase()));
  if (list.length >= 5000) return { error: "List is full." };
  await put(LIST, JSON.stringify([...list, it]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { ok: true };
}

type Venue = { kind: "aave"; id: string; pool: Address } | { kind: "morpho"; market: MarketParams; id: Hex; name: string };

export async function runAutoRefi(opts: { client?: PublicClient; send?: boolean; items?: RefiItem[]; contract?: Address; key?: Hex; markets?: MorphoMarket[] } = {}) {
  const ar = opts.contract ?? (AUTO_REFI || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!ar || !key) return { skipped: "Auto-refinance not configured" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const items = opts.items ?? (await readRefiUsers());
  const markets = opts.markets ?? (await morphoMarkets().catch(() => []));
  const results: { user: string; status: string }[] = [];
  const nowTs = Number((await client.getBlock()).timestamp);
  const cached = memo();
  // Every opted-in wallet's settings in one multicall per 100; only active wallets past their cooldown go further.
  const cfgs = new Map<RefiItem, readonly [number, number | bigint, number | bigint, boolean]>();
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100);
    const res = await client.multicall({ allowFailure: true, contracts: chunk.map((it) => ({ address: ar, abi: autoRefiAbi, functionName: "cfg", args: [it.user] }) as const) });
    chunk.forEach((it, j) => { if (res[j].status === "success") cfgs.set(it, res[j].result as never); else results.push({ user: it.user, status: "error: read" }); });
  }
  for (const it of items.filter((x) => cfgs.get(x)?.[3])) {
    try {
      const cfg = cfgs.get(it)!;
      if (nowTs < Number(cfg[2]) + Number(cfg[1])) { results.push({ user: it.user, status: "cooldown" }); continue; }
      // Where is the loan now?
      let from: Venue | null = null, debtAmt = 0n;
      for (const [id, m] of Object.entries(AAVE_MARKETS)) {
        const [, , v] = await cached(`rt:${m.dataProvider}:${it.debt}`, () => client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [it.debt] })).catch(() => [0, 0, "0x0000000000000000000000000000000000000000"] as const);
        if (v === "0x0000000000000000000000000000000000000000") continue;
        const d = await client.readContract({ address: v as Address, abi: erc20, functionName: "balanceOf", args: [it.user] });
        if (d > 0n) { from = { kind: "aave", id, pool: m.pool }; debtAmt = d; break; }
      }
      const pair = markets.filter((x) => x.collateral.address.toLowerCase() === it.coll.toLowerCase() && x.loan.address.toLowerCase() === it.debt.toLowerCase());
      if (!from) for (const x of pair) {
        const p = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [x.id, it.user] });
        if (p[1] > 0n) { from = { kind: "morpho", market: toParams(x.params), id: x.id, name: `Morpho ${x.collateral.symbol}/${x.loan.symbol}` }; debtAmt = 1n; break; }
      }
      if (!from) { results.push({ user: it.user, status: "no loan" }); continue; }
      // Guarded launch: size the loan in USD (Aave debt token balance, or Morpho shares → assets) before moving it.
      let sizeUsd = from.kind === "aave" ? Number(debtAmt) / 1e6 : 0;
      if (from.kind === "morpho") {
        const mid = from.id;
        const [p, st] = await Promise.all([client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [mid, it.user] }), client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [mid] })]);
        const mm = pair.find((x) => x.id === mid);
        sizeUsd = st[3] ? (Number(p[1]) * Number(st[2])) / Number(st[3]) / 10 ** (mm?.loan.decimals ?? 6) * (mm?.loan.priceUsd || 1) : 0;
      }
      const lim = await launchGuard(it.user, sizeUsd);
      if (lim) { results.push({ user: it.user, status: lim }); continue; }
      // Rates are the same for every wallet in a run: read each venue once.
      const rate = (v: Venue) => v.kind === "aave"
        ? cached(`ra:${v.pool}:${it.debt}`, () => client.readContract({ address: ar, abi: autoRefiAbi, functionName: "aaveRate", args: [v.pool, it.debt] }))
        : cached(`rm:${v.id}`, () => client.readContract({ address: ar, abi: autoRefiAbi, functionName: "morphoRate", args: [v.market] }));
      const now = await rate(from);
      const debtUsd = from.kind === "aave" ? Number(debtAmt) / 1e6 : 0;
      const cands: Venue[] = [
        ...Object.entries(AAVE_MARKETS).filter(([id]) => from!.kind !== "aave" || (from as { id: string }).id !== id).map(([id, m]) => ({ kind: "aave" as const, id, pool: m.pool })),
        ...pair.filter((x) => from!.kind !== "morpho" || (from as { id: Hex }).id !== x.id).filter((x) => x.liquidityUsd > Math.max(debtUsd * 1.2, 1000)).map((x) => ({ kind: "morpho" as const, market: toParams(x.params), id: x.id, name: `Morpho ${x.collateral.symbol}/${x.loan.symbol}` }))
      ];
      // An Aave-style lender at its borrow cap would refuse the new loan: skip it rather than burn a simulation.
      const full = await Promise.all(cands.map((v) => v.kind === "aave" ? cached(`cap:${v.id}:${it.debt}`, () => borrowCapFull(AAVE_MARKETS[v.id as keyof typeof AAVE_MARKETS].dataProvider, it.debt, client)) : Promise.resolve(false)));
      const open = cands.filter((_, i) => !full[i]);
      const ranked = (await Promise.all(open.map(async (v) => ({ v, r: await rate(v).catch(() => null) })))).filter((x): x is { v: Venue; r: bigint } => x.r != null && x.r + BigInt(cfg[0]) * 10n ** 14n <= now).sort((a, b) => (a.r < b.r ? -1 : 1));
      let st = `no cheaper lender (now ${(Number(now) / 1e16).toFixed(2)}%)`;
      for (const { v } of ranked.slice(0, 4)) {
        if (from.kind === "morpho" && v.kind === "morpho") continue; // Morpho → Morpho is AmphoraRefinancer's job
        const call = from.kind === "aave" && v.kind === "morpho" ? { functionName: "aaveToMorpho" as const, args: [it.user, from.pool, v.market] as const }
          : from.kind === "morpho" && v.kind === "aave" ? { functionName: "morphoToAave" as const, args: [it.user, from.market, v.pool] as const }
          : { functionName: "aaveToAave" as const, args: [it.user, (from as { pool: Address }).pool, (v as { pool: Address }).pool, it.coll, it.debt] as const };
        try {
          const sim = await client.simulateContract({ account, address: ar, abi: autoRefiAbi, ...call } as never);
          if (!opts.send) { st = `would move ${from.kind === "aave" ? from.id : from.name} → ${v.kind === "aave" ? v.id : v.name}`; break; }
          const est = await client.estimateContractGas({ account, address: ar, abi: autoRefiAbi, ...call } as never);
          const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: http(client.transport?.url as string | undefined, { timeout: 180_000 }) });
          const hash = await wallet.writeContract({ ...(sim as { request: object }).request, gas: (est * 14n) / 10n } as never);
          st = `${(await client.waitForTransactionReceipt({ hash })).status}: ${from.kind === "aave" ? from.id : from.name} → ${v.kind === "aave" ? v.id : v.name} ${hash}`;
          break;
        } catch (e) {
          // Keep why each venue was refused (cap reached, not cheaper after the move, …), not only the last one.
          const why = String((e as Error).message).match(/reverted with the following (?:reason|signature):\s*\n?([^\n]{0,60})/)?.[1] ?? String((e as Error).message).slice(0, 60);
          st = `${st.startsWith("not now:") ? `${st}; ` : "not now: "}${v.kind === "aave" ? v.id : v.name}: ${why.trim()}`;
        }
      }
      results.push({ user: it.user, status: st });
      if (opts.send) await logAction(it.user, "crossRefi", `Auto-refinance: ${st.split(" 0x")[0].replace(/^success: /, "moved your loan ")}`, st);
    } catch (e) { results.push({ user: it.user, status: `error: ${String((e as Error).message).slice(0, 80)}` }); }
  }
  return { checked: items.length, results };
}
