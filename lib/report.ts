import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import type { Address } from "viem";
import { evm } from "./onchain";
import { readHistory as readWorth, type Point } from "./portfolioHistory";
import { readIndex } from "./borrowerIndex";
import { lendingHistory } from "./historyData";
import { readLog } from "./keeperLog";

/**
 * Yearly report for one wallet: Hyperliquid realized PnL, fees and funding (paged through the whole year),
 * net lending interest estimated from Amphora's daily snapshots, liquidations from Amphora's on-chain index, and
 * lending actions when an explorer key is configured. Every figure says where it comes from and what it covers.
 */
const info = new InfoClient({ transport: new HttpTransport() });

export type YearReport = {
  wallet: string; year: number; from: number; to: number; generatedAt: number;
  perps: { fills: number; volumeUsd: number; realizedPnl: number; fees: number; funding: number; complete: boolean;
    byCoin: { coin: string; pnl: number; fees: number; funding: number; volume: number }[];
    byMonth: { month: string; pnl: number; fees: number; funding: number }[] };
  lending: { trackedDays: number; netInterestUsd: number; firstDay: string | null; worthStart: number | null; worthEnd: number | null;
    actions: { time: number; lender: string; kind: string; symbol: string; amount: number; hash: string }[]; actionsEnabled: boolean };
  liquidations: { protocol: string; block: number; approxTime: number; tx: string; amount: string }[];
  /** Transactions Amphora's keepers sent for this wallet during the year (auto-protect, stops, auto-refinance…). */
  automated: { time: number; job: string; action: string; hash: string }[];
};

const month = (t: number) => new Date(t).toISOString().slice(0, 7);

async function allFills(user: Address, from: number, to: number) {
  const out: Awaited<ReturnType<typeof info.userFillsByTime>> = [];
  let start = from, complete = true;
  for (let page = 0; page < 15; page++) {
    const f = await info.userFillsByTime({ user, startTime: start, endTime: to });
    out.push(...f);
    if (f.length < 2000) break;
    start = f[f.length - 1].time + 1;
    if (page === 14) complete = false;
  }
  return { fills: out, complete };
}
async function allFunding(user: Address, from: number, to: number) {
  const out: Awaited<ReturnType<typeof info.userFunding>> = [];
  let start = from, complete = true;
  for (let page = 0; page < 40; page++) {
    const f = await info.userFunding({ user, startTime: start, endTime: to });
    out.push(...f);
    if (f.length < 500) break;
    start = f[f.length - 1].time + 1;
    if (page === 39) complete = false;
  }
  return { funding: out, complete };
}

export async function yearReport(wallet: Address, year: number, mids: Record<string, number>): Promise<YearReport> {
  const from = Date.UTC(year, 0, 1), to = Math.min(Date.now(), Date.UTC(year + 1, 0, 1) - 1);
  const [{ fills, complete: c1 }, { funding, complete: c2 }, worth, idx, head, lend] = await Promise.all([
    allFills(wallet, from, to).catch(() => ({ fills: [], complete: false })),
    allFunding(wallet, from, to).catch(() => ({ funding: [], complete: false })),
    readWorth(wallet.toLowerCase()).catch(() => [] as Point[]),
    readIndex().catch(() => null),
    evm.getBlock().catch(() => null),
    lendingHistory(wallet, mids).catch(() => null)
  ]);
  const by = new Map<string, { coin: string; pnl: number; fees: number; funding: number; volume: number }>();
  const bm = new Map<string, { month: string; pnl: number; fees: number; funding: number }>();
  const row = (c: string) => by.get(c) ?? (by.set(c, { coin: c, pnl: 0, fees: 0, funding: 0, volume: 0 }).get(c)!);
  const mrow = (m: string) => bm.get(m) ?? (bm.set(m, { month: m, pnl: 0, fees: 0, funding: 0 }).get(m)!);
  let volumeUsd = 0, realizedPnl = 0, fees = 0, fund = 0;
  for (const f of fills) {
    const v = Number(f.px) * Number(f.sz), p = Number(f.closedPnl), fee = Number(f.fee);
    const r = row(f.coin); r.volume += v; r.pnl += p; r.fees += fee;
    const m = mrow(month(f.time)); m.pnl += p; m.fees += fee;
    volumeUsd += v; realizedPnl += p; fees += fee;
  }
  for (const x of funding) { const u = Number(x.delta.usdc); row(x.delta.coin).funding += u; mrow(month(x.time)).funding += u; fund += u; }

  // Lending: daily snapshots (net yearly rate and worth) recorded while Amphora tracked this wallet.
  const inYear = worth.filter((p) => { const t = Date.parse(p.d); return t >= from && t <= to; });
  const netInterest = inYear.reduce((a, p) => a + p.netYear / 365, 0);

  // Liquidations of this wallet in Amphora's index, dated from block numbers (~1 block per second on HyperEVM).
  const w = wallet.toLowerCase();
  const nowBlock = head ? Number(head.number) : 0, nowTs = head ? Number(head.timestamp) * 1000 : Date.now();
  const liqs = (idx?.liqs ?? []).filter((l) => l.borrower.toLowerCase() === w)
    .map((l) => ({ protocol: l.protocol, block: l.block, approxTime: nowTs - (nowBlock - l.block) * 984, tx: l.tx, amount: l.amount }))
    .filter((l) => l.approxTime >= from && l.approxTime <= to);

  return {
    wallet, year, from, to, generatedAt: Date.now(),
    perps: { fills: fills.length, volumeUsd, realizedPnl, fees, funding: fund, complete: c1 && c2,
      byCoin: [...by.values()].sort((a, b) => Math.abs(b.pnl + b.funding - b.fees) - Math.abs(a.pnl + a.funding - a.fees)),
      byMonth: [...bm.values()].sort((a, b) => a.month.localeCompare(b.month)) },
    lending: {
      trackedDays: inYear.length, netInterestUsd: netInterest, firstDay: inYear[0]?.d ?? null,
      worthStart: inYear[0]?.worth ?? null, worthEnd: inYear[inYear.length - 1]?.worth ?? null,
      actions: (lend?.events ?? []).filter((e) => e.time >= from && e.time <= to).map((e) => ({ time: e.time, lender: e.lender, kind: e.kind, symbol: e.symbol, amount: e.amount, hash: e.hash })),
      actionsEnabled: !!lend?.enabled
    },
    liquidations: liqs,
    automated: (await readLog(wallet).catch(() => [])).filter((a) => a.hash && a.at >= from && a.at <= to).map((a) => ({ time: a.at, job: a.job, action: a.action, hash: a.hash! }))
  };
}
