/**
 * Amphora public API client. Zero dependencies; works in browsers, Node 18+, Bun and Deno.
 *
 *   import { Amphora } from "@amphora-markets/sdk";
 *   const a = new Amphora();
 *   const hype = await a.risk("HYPE");            // safe LTV from live order-book depth
 *   const best = (await a.rates("HYPE", "USDC")).quotes[0];
 *   const loans = await a.loans("0x…");          // health of every loan of a wallet
 */
export type Collateral = "HYPE" | "kHYPE" | "BTC" | "ETH";
export type Borrow = "USDC" | "USDT0" | "USDe" | "USDH" | "feUSD";

export type RiskAsset = {
  coin: string; mid: number; spreadBps: number; safeLtv: number; liqThreshold: number;
  tier: string; fundingApr: number; dayVolumeUsd: number; change24h: number;
  depth: { band: number; bidUsd: number; askUsd: number }[];
};
export type Quote = {
  lender: { id: string; name: string; url: string; kind: string };
  borrowApy: number; maxLtv: number; liquidityUsd: number; borrowSymbol: string;
  open?: boolean; status?: string; note?: string; direct?: boolean;
};
export type YieldOffer = { lenderId: string; name: string; apy: number; tvlUsd: number; open: boolean; kind: "pool" | "vault"; vault?: string };
export type FixedYield = { name: string; market: string; pt: string; underlying: string; expiry: string; fixedApy: number; liquidityUsd: number };
export type Loans = {
  positions: { id: string; name: string; collateralUsd: number; debtUsd: number; healthFactor: number | null }[];
  felix: { id: string; branch: string; collUsd: number; debt: number; healthFactor: number; liquidationPrice: number }[];
  morpho?: { market: { id: string; collateral: { symbol: string }; loan: { symbol: string } }; collateralUsd: number; debtUsd: number; healthFactor: number | null; liqPrice: number | null }[];
};
export type Interest = {
  lines: { source: string; side: "earn" | "borrow"; asset: string; usd: number; apy: number; yearlyUsd: number }[];
  earnYearUsd: number; costYearUsd: number; netMonthUsd: number; netWorthUsd: number;
};

export class AmphoraError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export class Amphora {
  constructor(private base = "https://amphora-seven.vercel.app", private fetcher: typeof fetch = fetch) {}

  private async get<T>(path: string): Promise<T> {
    const r = await this.fetcher(`${this.base}/api/v1${path}`, { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new AmphoraError(r.status, (j as { error?: string }).error ?? r.statusText);
    return j as T;
  }

  /** Every asset's safe LTV, liquidation threshold and depth, or one asset. */
  risk(): Promise<{ assets: RiskAsset[]; updatedAt: number }>;
  risk(coin: string): Promise<RiskAsset>;
  async risk(coin?: string) {
    if (!coin) return this.get(`/risk`);
    return (await this.get<{ asset: RiskAsset }>(`/risk/${encodeURIComponent(coin)}`)).asset;
  }
  /** Live lender quotes for a collateral → borrow pair, cheapest open quote first. */
  rates(collateral: Collateral, borrow: Borrow) { return this.get<{ quotes: Quote[]; updatedAt: number }>(`/rates?collateral=${collateral}&borrow=${borrow}`); }
  /** Supply rates for an asset across pools and curated Morpho vaults. */
  yields(asset: "USDC" | "USDT0" | "HYPE") { return this.get<{ offers: YieldOffer[] }>(`/yields?asset=${asset}`); }
  /** Pendle PT markets on HyperEVM with their fixed APY. */
  fixedYield() { return this.get<{ markets: FixedYield[] }>(`/fixed-yield`); }
  /** Hyperliquid funding now and over 7 days. */
  funding(coin = "HYPE") { return this.get<unknown>(`/funding?coin=${encodeURIComponent(coin)}`); }
  /** Every open loan of a wallet on HyperLend, HypurrFi, Felix and Morpho, with health factors. */
  loans(address: string) { return this.get<Loans>(`/wallets/${address}/loans`); }
  /** What a wallet earns and pays in interest, per line and per month. */
  interest(address: string) { return this.get<Interest>(`/wallets/${address}/interest`); }
}

export type StreamTopic = `rates:${Collateral}/${Borrow}` | `wallet:0x${string}` | "radar" | "status";
export type StreamMessage =
  | { type: "hello"; topics: Record<string, string>; limits: { topics: number; wallets: number }; keyed: boolean; closesInMs: number }
  | { type: "subscribed" | "unsubscribed"; topic: string; everyMs?: number }
  | { type: "update"; topic: string; at: string; data: unknown }
  | { type: "error"; topic?: string; error: string }
  | { type: "ping"; at: string }
  | { type: "bye"; reconnect: boolean; reason: string };

/**
 * Live stream over WebSocket: subscribe to topics and get a snapshot, then an update whenever the data changes.
 * Reconnects by itself (the server ends each connection after ~13 minutes with a "bye"). Works in browsers and in
 * Node 22+ (global WebSocket). Returns a handle to change topics or stop.
 */
export function stream(topics: StreamTopic[], onMessage: (m: StreamMessage) => void, opts: { baseUrl?: string; apiKey?: string } = {}) {
  const base = (opts.baseUrl ?? "https://amphora-seven.vercel.app").replace(/^http/, "ws").replace(/\/$/, "");
  const url = `${base}/api/v1/stream${opts.apiKey ? `?key=${encodeURIComponent(opts.apiKey)}` : ""}`;
  let subs = [...topics], ws: WebSocket | null = null, stopped = false, wait = 1000;
  const open = () => {
    ws = new WebSocket(url);
    ws.onopen = () => { wait = 1000; ws!.send(JSON.stringify({ subscribe: subs })); };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(String(e.data)) as StreamMessage); } catch { /* ignore */ } };
    ws.onclose = () => { if (!stopped) { setTimeout(open, wait); wait = Math.min(wait * 2, 30_000); } };
  };
  open();
  return {
    subscribe(t: StreamTopic[]) { subs = [...new Set([...subs, ...t])]; ws?.readyState === 1 && ws.send(JSON.stringify({ subscribe: t })); },
    unsubscribe(t: StreamTopic[]) { subs = subs.filter((x) => !t.includes(x)); ws?.readyState === 1 && ws.send(JSON.stringify({ unsubscribe: t })); },
    close() { stopped = true; ws?.close(); }
  };
}
