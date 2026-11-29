import { get, put } from "@vercel/blob";
import { createPublicClient, fallback, http, parseAbiItem, type Address, type Hex } from "viem";
import { hyperEvm } from "./chains";
import { AAVE_MARKETS } from "./aave";
import { MORPHO } from "./morpho";

/**
 * Amphora's own borrower index for HyperEVM, built from on-chain events because the public RPC only serves
 * 1,000-block log windows and no lender publishes a borrower list. Each scheduled run scans new blocks forward and
 * backfills older history in chunks, so the index fills up over a few days and then stays current.
 */
const PATH = "index/borrowers-v1.json";
const SPAN = 1000n;              // RPC maximum per getLogs
const FORWARD_CALLS = 24;        // ~6.5 h of new blocks per run, far more than 5 minutes produce
const BACK_CALLS = 60;           // ~16 h of history per run
const PARALLEL = 4;
// Logs come from several public RPCs in turn, so one provider's rate limit does not stall the index.
const evm = createPublicClient({ chain: hyperEvm, transport: fallback([http("https://rpc.hyperliquid.xyz/evm"), http("https://rpc.hypurrscan.io"), http("https://hyperliquid-json-rpc.stakely.io")], { retryCount: 2 }) });
const HISTORY_BLOCKS = 36_000_000n; // ~13 months at ~1 block/s

export type Liq = { protocol: string; market: string; borrower: string; debtAsset: string; amount: string; block: number; tx: string };
type Store = { head: number; tail: number; floor: number; aave: Record<string, string[]>; morpho: string[]; liqs: Liq[] };

const aaveBorrow = parseAbiItem("event Borrow(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint8 interestRateMode, uint256 borrowRate, uint16 indexed referralCode)");
const aaveLiq = parseAbiItem("event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)");
const mBorrow = parseAbiItem("event Borrow(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets, uint256 shares)");
const mLiq = parseAbiItem("event Liquidate(bytes32 indexed id, address indexed caller, address indexed borrower, uint256 repaidAssets, uint256 repaidShares, uint256 seizedAssets, uint256 badDebtAssets, uint256 badDebtShares)");

export async function readIndex(): Promise<Store | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const r = await get(PATH, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return null;
    return (await new Response(r.stream).json()) as Store;
  } catch { return null; }
}

async function scan(from: bigint, to: bigint, s: Store, collectLiqs: boolean) {
  const pools = Object.entries(AAVE_MARKETS).map(([id, m]) => ({ id, pool: m.pool }));
  // One request per window: all four events from both Aave-style pools and Morpho.
  const logs = await evm.getLogs({ address: [...pools.map((p) => p.pool), MORPHO], events: [aaveBorrow, aaveLiq, mBorrow, mLiq], fromBlock: from, toBlock: to });
  for (const l of logs) {
    const isMorpho = l.address.toLowerCase() === MORPHO.toLowerCase();
    const pid = pools.find((p) => p.pool.toLowerCase() === l.address.toLowerCase())?.id;
    const a = l.args as Record<string, unknown>;
    if (l.eventName === "Borrow" && !isMorpho && pid && a.onBehalfOf) (s.aave[pid] ??= []).push(String(a.onBehalfOf).toLowerCase());
    else if (l.eventName === "Borrow" && isMorpho && a.id && a.onBehalf) s.morpho.push(`${a.id}:${String(a.onBehalf).toLowerCase()}`);
    else if (collectLiqs && l.eventName === "LiquidationCall" && pid) s.liqs.push({ protocol: pid, market: String(a.collateralAsset), borrower: String(a.user), debtAsset: String(a.debtAsset), amount: String(a.debtToCover), block: Number(l.blockNumber), tx: l.transactionHash });
    else if (collectLiqs && l.eventName === "Liquidate" && isMorpho) s.liqs.push({ protocol: "morpho", market: String(a.id), borrower: String(a.borrower), debtAsset: "", amount: String(a.repaidAssets), block: Number(l.blockNumber), tx: l.transactionHash });
  }
}

async function ranges(start: bigint, end: bigint, dir: 1 | -1, calls: number) {
  const out: [bigint, bigint][] = [];
  let cur = start;
  for (let i = 0; i < calls; i++) {
    if (dir === 1) { if (cur > end) break; const to = cur + SPAN - 1n > end ? end : cur + SPAN - 1n; out.push([cur, to]); cur = to + 1n; }
    else { if (cur < end) break; const from = cur - SPAN + 1n < end ? end : cur - SPAN + 1n; out.push([from, cur]); cur = from - 1n; }
  }
  return out;
}

/** One indexing step: scan forward to the chain head, backfill a chunk of history, save. */
export async function indexStep() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { skipped: "no blob" };
  const head = await evm.getBlockNumber();
  const s: Store = (await readIndex()) ?? { head: Number(head), tail: Number(head), floor: Number(head - HISTORY_BLOCKS), aave: {}, morpho: [], liqs: [] };
  const fwd = await ranges(BigInt(s.head) + 1n, head, 1, FORWARD_CALLS);
  const back = s.tail > s.floor ? await ranges(BigInt(s.tail) - 1n, BigInt(s.floor), -1, BACK_CALLS) : [];
  let failed = 0;
  // Cursors move only across a contiguous run of successfully scanned ranges, so a failed window is retried next time.
  async function run(list: [bigint, bigint][], liq: boolean, ok: (r: [bigint, bigint]) => void) {
    for (let i = 0; i < list.length; i += PARALLEL) {
      const batch = list.slice(i, i + PARALLEL);
      const res = await Promise.allSettled(batch.map((r) => scan(r[0], r[1], s, liq)));
      for (let k = 0; k < res.length; k++) { if (res[k].status === "rejected") { failed++; return; } ok(batch[k]); }
    }
  }
  await run(fwd, true, (r) => { s.head = Number(r[1]); });
  await run(back, false, (r) => { s.tail = Number(r[0]); });
  for (const k of Object.keys(s.aave)) s.aave[k] = [...new Set(s.aave[k])];
  s.morpho = [...new Set(s.morpho)];
  s.liqs = [...new Map(s.liqs.map((l) => [l.tx + l.borrower, l])).values()].sort((a, b) => b.block - a.block).slice(0, 60);
  await put(PATH, JSON.stringify(s), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  const progress = s.floor < s.head ? (s.head - s.tail) / (s.head - s.floor) : 1;
  return { forward: fwd.length, back: back.length, failed, borrowers: Object.values(s.aave).reduce((a, x) => a + x.length, 0), morphoPositions: s.morpho.length, backfill: Math.min(1, progress) };
}

export type { Store as BorrowerIndex };
export const morphoPair = (p: string) => { const [id, user] = p.split(":"); return { id: id as Hex, user: user as Address }; };
