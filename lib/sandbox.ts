import { formatUnits, parseAbi, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS, poolAbi, userReserveAbi } from "./aave";
import { FELIX, felixPrice, borrowerOpsAbi, troveManagerAbi, type FelixBranch } from "./felix";
import { aaveXray } from "./lenderXray";
import { readIndex } from "./borrowerIndex";
import { morphoMarkets } from "./morphoApi";
import { loadRisk } from "./riskdata";
import { riskCoin } from "./vaultFlags";

/**
 * Risk sandbox: try a parameter change before making it. For a HyperLend/HypurrFi reserve (liquidation threshold),
 * a Felix branch (minimum collateral ratio) or a Morpho market (LLTV of a market with the same pair), it replays every
 * known position under the current and the proposed value and reports: loans that would become liquidatable at once,
 * collateral sold as the coin falls (cascade), bad debt after a price shock, and the setting against Amphora's
 * depth-based line. Positions come from on-chain reads (Felix: every trove; Aave forks: Amphora's borrower index;
 * Morpho: Morpho's API). Approximation: only this collateral moves; debts stay put.
 */
export type Pos = { owner: string; debtUsd: number; collUsd: number; other: number; lt: number };
export type SandboxResult = {
  subject: string; field: string; current: number; proposed: number; coin: string | null; depthLine: number | null;
  positions: number; coverage: number;
  affected: { count: number; debtUsd: number; top: { owner: string; debtUsd: number; hfBefore: number; hfAfter: number }[] };
  cascade: { drop: number; before: number; after: number }[];
  shock: { drop: number; soldBefore: number; soldAfter: number; badDebt: number };
  bidDepth5: number;
};

const DROPS = [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5];
const MIN = 100;

/** Health with collateral `c` (this asset, USD) at threshold `lt`, plus `other` weighted collateral, against `d`. */
const hfOf = (p: Pos, lt: number, drop = 0) => (p.other + p.collUsd * (1 - drop) * lt) / p.debtUsd;
/** Collateral sold when a position is liquidated after a fall `d`: Aave closes half, Morpho/Felix the whole loan. */
function sold(p: Pos, lt: number, d: number, closeFactor: number, bonus: number) {
  if (hfOf(p, lt, 0) < 1) return 0; // already liquidatable: counted in "affected", not in the fall
  if (hfOf(p, lt, d) >= 1) return 0;
  return Math.min(p.collUsd * (1 - d), closeFactor * p.debtUsd * (1 + bonus));
}

function analyse(subject: string, field: string, pos: Pos[], current: number, proposed: number, coin: string | null, depthLine: number | null, bid5: number, closeFactor: number, bonus: number, shock: number, coverage: number, ltOf: (x: number) => number = (x) => x): SandboxResult {
  const a = ltOf(current), b = ltOf(proposed);
  const hit = pos.filter((p) => hfOf(p, a) >= 1 && hfOf(p, b) < 1);
  const sum = (lt: number, d: number) => pos.reduce((s, p) => s + sold(p, lt, d, closeFactor, bonus), 0);
  const bad = pos.reduce((s, p) => s + Math.max(0, p.debtUsd - (p.collUsd * (1 - shock) + p.other / Math.max(p.lt, 0.01))), 0);
  return {
    subject, field, current, proposed, coin, depthLine, positions: pos.length, coverage,
    affected: { count: hit.length, debtUsd: hit.reduce((s, p) => s + p.debtUsd, 0), top: hit.sort((x, y) => y.debtUsd - x.debtUsd).slice(0, 8).map((p) => ({ owner: p.owner, debtUsd: p.debtUsd, hfBefore: hfOf(p, a), hfAfter: hfOf(p, b) })) },
    cascade: DROPS.map((d) => ({ drop: d, before: sum(a, d), after: sum(b, d) })),
    shock: { drop: shock, soldBefore: sum(a, shock), soldAfter: sum(b, shock), badDebt: bad },
    bidDepth5: bid5
  };
}

async function depth(sym: string) {
  const coin = riskCoin(sym);
  const r = coin ? (await loadRisk(14)).find((x) => x.coin === coin) : null;
  return { coin, line: r?.liqThreshold ?? null, bid5: r?.depth.find((d) => d.band === 0.05)?.bidUsd ?? 0 };
}

// ---- HyperLend / HypurrFi: liquidation threshold of one reserve ---------------------------------------------------
const decAbi = parseAbi(["function decimals() view returns (uint8)"]);
const posMemo = new Map<string, { at: number; v: Pos[]; coverage: number }>();
async function aavePositions(id: "hyperlend" | "hypurrfi", asset: Address, price: number, lt: number) {
  const k = `${id}:${asset.toLowerCase()}`;
  const m = posMemo.get(k);
  if (m && Date.now() - m.at < 10 * 60_000) return m;
  const idx = await readIndex();
  const users = (idx?.aave[id] ?? []) as Address[];
  const mk = AAVE_MARKETS[id];
  const [acct, bal, dec] = await Promise.all([
    evm.multicall({ allowFailure: true, batchSize: 4096, contracts: users.map((u) => ({ address: mk.pool, abi: poolAbi, functionName: "getUserAccountData" as const, args: [u] as const })) }),
    evm.multicall({ allowFailure: true, batchSize: 4096, contracts: users.map((u) => ({ address: mk.dataProvider, abi: userReserveAbi, functionName: "getUserReserveData" as const, args: [asset, u] as const })) }),
    evm.readContract({ address: asset, abi: decAbi, functionName: "decimals" }).catch(() => 18)
  ]);
  const v: Pos[] = [];
  users.forEach((u, i) => {
    if (acct[i].status !== "success" || bal[i].status !== "success") return;
    const a = acct[i].result as readonly bigint[], b = bal[i].result;
    const debt = Number(a[1]) / 1e8;
    if (debt < MIN || !b[8]) return;
    const c = (Number(b[0]) / 10 ** Number(dec)) * price;
    if (c < 1) return;
    const S = (Number(a[0]) / 1e8) * (Number(a[3]) / 1e4);
    v.push({ owner: u, debtUsd: debt, collUsd: c, other: Math.max(0, S - c * lt), lt: Number(a[3]) / 1e4 });
  });
  const r = { at: Date.now(), v, coverage: idx ? Math.min(1, (idx.head - idx.tail) / Math.max(1, idx.head - idx.floor)) : 0 };
  posMemo.set(k, r);
  return r;
}

export async function sandboxAave(id: "hyperlend" | "hypurrfi", asset: Address, proposed: number, shock: number): Promise<SandboxResult> {
  const r = (await aaveXray(id)).find((x) => x.asset.toLowerCase() === asset.toLowerCase());
  if (!r || !r.collateral) throw new Error("Not a collateral reserve");
  const [{ v, coverage }, d] = await Promise.all([aavePositions(id, r.asset, r.priceUsd, r.liqThreshold), depth(r.symbol)]);
  return analyse(`${AAVE_MARKETS[id].name} ${r.symbol}`, "Liquidation threshold", v, r.liqThreshold, proposed, d.coin, d.line, d.bid5, 0.5, r.liqBonus, shock, coverage);
}

// ---- Felix: minimum collateral ratio of one branch -----------------------------------------------------------------
const tmIds = parseAbi(["function getTroveIdsCount() view returns (uint256)", "function getTroveFromTroveIdsArray(uint256 index) view returns (uint256)"]);
export async function sandboxFelix(branch: FelixBranch, proposedMcr: number, shock: number): Promise<SandboxResult> {
  const b = FELIX.branches[branch];
  const [count, price, mcr] = await Promise.all([
    evm.readContract({ address: b.tm, abi: tmIds, functionName: "getTroveIdsCount" }),
    felixPrice(evm as never, b.price),
    evm.readContract({ address: b.bo, abi: borrowerOpsAbi, functionName: "MCR" })
  ]);
  const n = Number(count > 3000n ? 3000n : count);
  const ids = await evm.multicall({ allowFailure: false, batchSize: 4096, contracts: Array.from({ length: n }, (_, i) => ({ address: b.tm, abi: tmIds, functionName: "getTroveFromTroveIdsArray" as const, args: [BigInt(i)] as const })) });
  const data = await evm.multicall({ allowFailure: true, batchSize: 4096, contracts: ids.map((id) => ({ address: b.tm, abi: troveManagerAbi, functionName: "getLatestTroveData" as const, args: [id] as const })) });
  const px = Number(formatUnits(price, 18)), cur = Number(formatUnits(mcr, 18));
  const pos: Pos[] = [];
  data.forEach((x, i) => {
    if (x.status !== "success") return;
    const debt = Number(formatUnits(x.result.entireDebt, 18)), coll = Number(formatUnits(x.result.entireColl, 18)) * px;
    if (debt >= MIN) pos.push({ owner: `trove ${ids[i].toString().slice(0, 8)}…`, debtUsd: debt, collUsd: coll, other: 0, lt: 1 / cur });
  });
  const d = await depth(branch === "BTC" ? "UBTC" : "HYPE");
  // A trove is liquidatable when coll/debt < MCR, i.e. "threshold" = 1/MCR in LTV terms.
  return analyse(`Felix ${branch}`, "Minimum collateral ratio", pos, cur, proposedMcr, d.coin, d.line, d.bid5, 1, 0.05, shock, 1, (x) => 1 / x);
}

// ---- Morpho: LLTV for the same collateral/loan pair ----------------------------------------------------------------
export async function sandboxMorpho(marketId: string, proposedLltv: number, shock: number): Promise<SandboxResult> {
  const m = (await morphoMarkets()).find((x) => x.id.toLowerCase() === marketId.toLowerCase());
  if (!m) throw new Error("Unknown market");
  type P = { user: { address: string }; state: { borrowAssetsUsd: number | null; collateralUsd: number | null } | null };
  const r = await fetch("https://blue-api.morpho.org/graphql", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({ query: `{ marketPositions(first: 1000, where: { chainId_in: [999], marketUniqueKey_in: ["${m.id}"], borrowShares_gte: "1" }) { items { user { address } state { borrowAssetsUsd collateralUsd } } } }` }) });
  const items = ((await r.json()) as { data?: { marketPositions: { items: P[] } } }).data?.marketPositions.items ?? [];
  const pos: Pos[] = items.filter((p) => (p.state?.borrowAssetsUsd ?? 0) >= MIN).map((p) => ({ owner: p.user.address, debtUsd: p.state!.borrowAssetsUsd!, collUsd: p.state!.collateralUsd ?? 0, other: 0, lt: m.lltv }));
  const d = await depth(m.collateral.symbol);
  return analyse(`Morpho ${m.collateral.symbol}/${m.loan.symbol}`, "LLTV", pos, m.lltv, proposedLltv, d.coin, d.line, d.bid5, 1, 0.05, shock, 1);
}

/** What the sandbox can test, for its pickers. */
export async function sandboxOptions() {
  const [hl, hf, mk] = await Promise.all([aaveXray("hyperlend").catch(() => []), aaveXray("hypurrfi").catch(() => []), morphoMarkets().catch(() => [])]);
  const aave = (id: string, rs: Awaited<ReturnType<typeof aaveXray>>) => rs.filter((r) => r.collateral && r.liqThreshold > 0 && r.supplyUsd > 50_000).map((r) => ({ lender: id, asset: r.asset, symbol: r.symbol, lt: r.liqThreshold, supplyUsd: r.supplyUsd }));
  return {
    aave: [...aave("hyperlend", hl), ...aave("hypurrfi", hf)],
    felix: await Promise.all((Object.keys(FELIX.branches) as FelixBranch[]).map(async (b) => ({ branch: b, mcr: Number(formatUnits(await evm.readContract({ address: FELIX.branches[b].bo, abi: borrowerOpsAbi, functionName: "MCR" }).catch(() => 0n), 18)) }))),
    morpho: mk.filter((m) => m.collateral.symbol && m.liquidityUsd > 20_000).map((m) => ({ id: m.id, name: `${m.collateral.symbol}/${m.loan.symbol}`, lltv: m.lltv }))
  };
}
