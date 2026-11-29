import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { decodeEventLog, formatUnits, parseAbi, type Address, type Hex } from "viem";
import { AAVE_MARKETS, PORTFOLIO_TOKENS, priceOf } from "./aave";
import { lenderPositions } from "./onchain";

const info = new InfoClient({ transport: new HttpTransport() });

export type HlSummary = {
  fills: number; capped: boolean; volumeUsd: number; realizedPnl: number; fees: number; funding: number;
  byCoin: { coin: string; pnl: number; fees: number; funding: number; volume: number }[];
  recent: { time: number; coin: string; dir: string; px: number; sz: number; pnl: number; fee: number }[];
};

/** Hyperliquid trading history: realized PnL, fees and funding over `days`. */
export async function hlSummary(user: Address, days = 30): Promise<HlSummary> {
  const since = Date.now() - days * 86400_000;
  const [fills, funding] = await Promise.all([info.userFillsByTime({ user, startTime: since }), info.userFunding({ user, startTime: since })]);
  const by = new Map<string, { coin: string; pnl: number; fees: number; funding: number; volume: number }>();
  const row = (c: string) => by.get(c) ?? (by.set(c, { coin: c, pnl: 0, fees: 0, funding: 0, volume: 0 }).get(c)!);
  let volumeUsd = 0, realizedPnl = 0, fees = 0, fund = 0;
  for (const f of fills) {
    const r = row(f.coin), v = Number(f.px) * Number(f.sz), p = Number(f.closedPnl), fee = Number(f.fee);
    r.volume += v; r.pnl += p; r.fees += fee; volumeUsd += v; realizedPnl += p; fees += fee;
  }
  for (const x of funding) { const u = Number(x.delta.usdc); row(x.delta.coin).funding += u; fund += u; }
  return {
    fills: fills.length, capped: fills.length >= 2000 || funding.length >= 500, volumeUsd, realizedPnl, fees, funding: fund,
    byCoin: [...by.values()].sort((a, b) => Math.abs(b.pnl + b.funding) - Math.abs(a.pnl + a.funding)).slice(0, 12),
    recent: fills.slice(-15).reverse().map((f) => ({ time: f.time, coin: f.coin, dir: f.dir, px: Number(f.px), sz: Number(f.sz), pnl: Number(f.closedPnl), fee: Number(f.fee) }))
  };
}

const aaveEvents = parseAbi([
  "event Supply(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint16 indexed referralCode)",
  "event Withdraw(address indexed reserve, address indexed user, address indexed to, uint256 amount)",
  "event Borrow(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint8 interestRateMode, uint256 borrowRate, uint16 indexed referralCode)",
  "event Repay(address indexed reserve, address indexed user, address indexed repayer, uint256 amount, bool useATokens)"
]);

export type LendingEvent = { lender: string; kind: string; symbol: string; amount: number; time: number; hash: Hex };
export type LendingHistory = { enabled: boolean; events: LendingEvent[]; interestEarnedUsd: number; interestPaidUsd: number; note?: string };

/**
 * Lending history from HyperEVM logs via the Etherscan V2 API (chain 999). Needs ETHERSCAN_API_KEY;
 * public HyperEVM RPCs only allow 1,000-block log queries, which cannot cover a wallet's history.
 */
export async function lendingHistory(user: Address, mids: Record<string, number>): Promise<LendingHistory> {
  const key = process.env.ETHERSCAN_API_KEY;
  if (!key) return { enabled: false, events: [], interestEarnedUsd: 0, interestPaidUsd: 0 };
  const topicUser = ("0x" + user.slice(2).toLowerCase().padStart(64, "0")) as Hex;
  const tokens = new Map(PORTFOLIO_TOKENS.map((t) => [t.address.toLowerCase(), t]));
  const events: LendingEvent[] = [];
  const net = new Map<string, { supplied: number; borrowed: number }>(); // per lender:symbol
  for (const [id, m] of Object.entries(AAVE_MARKETS)) {
    const url = `https://api.etherscan.io/v2/api?chainid=999&module=logs&action=getLogs&address=${m.pool}&topic2=${topicUser}&fromBlock=0&toBlock=latest&page=1&offset=1000&apikey=${key}`;
    const j = await fetch(url, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (!j || j.status !== "1" || !Array.isArray(j.result)) {
      if (j?.result && typeof j.result === "string" && !/No records/i.test(j.result)) return { enabled: true, events: [], interestEarnedUsd: 0, interestPaidUsd: 0, note: j.result };
      continue;
    }
    for (const l of j.result as { topics: Hex[]; data: Hex; timeStamp: string; transactionHash: Hex }[]) {
      try {
        const d = decodeEventLog({ abi: aaveEvents, topics: l.topics as [Hex, ...Hex[]], data: l.data });
        const tk = tokens.get(String(d.args.reserve).toLowerCase());
        if (!tk) continue;
        const amount = Number(formatUnits(d.args.amount as bigint, tk.decimals));
        const k = `${id}:${tk.symbol}`;
        const n = net.get(k) ?? { supplied: 0, borrowed: 0 };
        if (d.eventName === "Supply") n.supplied += amount;
        if (d.eventName === "Withdraw") n.supplied -= amount;
        if (d.eventName === "Borrow") n.borrowed += amount;
        if (d.eventName === "Repay") n.borrowed -= amount;
        net.set(k, n);
        events.push({ lender: m.name, kind: d.eventName, symbol: tk.symbol, amount, time: Number(l.timeStamp) * 1000, hash: l.transactionHash });
      } catch {}
    }
  }
  // Interest = what you hold or owe now minus what you put in or took out.
  const positions = await lenderPositions(user).catch(() => []);
  let earned = 0, paid = 0;
  for (const p of positions) {
    for (const s of p.supplied) { const n = net.get(`${p.id}:${s.symbol}`); if (n) earned += Math.max(0, s.amount - n.supplied) * priceOf(s.symbol, mids); }
    for (const b of p.borrowed) { const n = net.get(`${p.id}:${b.symbol}`); if (n) paid += Math.max(0, b.amount - n.borrowed) * priceOf(b.symbol, mids); }
  }
  return { enabled: true, events: events.sort((a, b) => b.time - a.time).slice(0, 100), interestEarnedUsd: earned, interestPaidUsd: paid };
}
