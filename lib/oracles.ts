import { get, put } from "@vercel/blob";
import { parseAbi, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_MARKETS } from "./aave";
import { FELIX, felixPrice } from "./felix";
import { morphoMarkets } from "./morphoApi";
import type { ParamEvent } from "./paramWatch";

/**
 * Oracle monitor: the price each lender uses for liquidations, next to Hyperliquid's mid price, and how long ago it
 * last updated. HyperLend and HypurrFi (Aave oracles and their sources), Felix branch feeds, and Morpho market
 * oracles. Run every 5 minutes; two bad readings in a row open an incident that is pushed to affected wallets.
 */
const listAbi = parseAbi(["function getReservesList() view returns (address[])", "function ADDRESSES_PROVIDER() view returns (address)", "function getPriceOracle() view returns (address)", "function getSourceOfAsset(address) view returns (address)", "function getAssetPrice(address) view returns (uint256)"]);
const aggAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)", "function description() view returns (string)"]);
const symAbi = parseAbi(["function symbol() view returns (string)"]);
const morphoOracleAbi = parseAbi(["function price() view returns (uint256)"]);

/** Token symbol → Hyperliquid coin with the same price. Liquid-staking tokens are left out: they trade at a rate. */
const HL: Record<string, string> = { WHYPE: "HYPE", HYPE: "HYPE", UBTC: "BTC", UETH: "ETH", USOL: "SOL", UFART: "FARTCOIN", UPUMP: "PUMP" };
const STABLE = /^(USDC|USD₮0|USDT0|USDE|USDH|USDHL|FEUSD)$/i;

export type OracleRow = {
  id: string; protocol: string; protocolId: string; asset: string; assetAddress?: string; market?: string;
  oracle: Address; source?: string; priceUsd: number; refUsd: number | null; deviation: number | null; ageSec: number | null;
  status: "ok" | "watch" | "bad";
};

const DEV_WATCH = 0.01, DEV_BAD = 0.03;
const AGE_WATCH = 24 * 3600, AGE_BAD = 48 * 3600;
/**
 * Deviation from Hyperliquid decides on its own. Age matters for volatile assets: a price not updated for two days
 * is "bad" unless it still matches the market. Stablecoin feeds that sit at $1 are not flagged for age.
 */
function judge(dev: number | null, age: number | null, stable = false): OracleRow["status"] {
  const d = dev == null ? null : Math.abs(dev);
  if (d != null && d >= DEV_BAD) return "bad";
  if (!stable && age != null && age >= AGE_BAD && (d == null || d >= DEV_WATCH)) return "bad";
  if (d != null && d >= DEV_WATCH) return "watch";
  if (!stable && age != null && age >= AGE_WATCH) return "watch";
  return "ok";
}

async function hlMids(): Promise<Record<string, number>> {
  const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" });
  const j = (await r.json()) as Record<string, string>;
  return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Number(v)]));
}
const refOf = (sym: string, mids: Record<string, number>) => (STABLE.test(sym) ? 1 : HL[sym.toUpperCase()] ? mids[HL[sym.toUpperCase()]] ?? null : null);

export async function readOracles(): Promise<OracleRow[]> {
  const [mids, head] = await Promise.all([hlMids(), evm.getBlock()]);
  const now = Number(head.timestamp);
  const rows: OracleRow[] = [];

  await Promise.all(Object.entries(AAVE_MARKETS).map(async ([id, m]) => {
    const list = await evm.readContract({ address: m.pool, abi: listAbi, functionName: "getReservesList" });
    const ap = await evm.readContract({ address: m.pool, abi: listAbi, functionName: "ADDRESSES_PROVIDER" });
    const oracle = await evm.readContract({ address: ap, abi: listAbi, functionName: "getPriceOracle" });
    const [syms, px, src] = await Promise.all([
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: a, abi: symAbi, functionName: "symbol" as const })) }),
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: oracle, abi: listAbi, functionName: "getAssetPrice" as const, args: [a] as const })) }),
      evm.multicall({ allowFailure: true, contracts: list.map((a) => ({ address: oracle, abi: listAbi, functionName: "getSourceOfAsset" as const, args: [a] as const })) })
    ]);
    const sources = list.map((_, i) => (src[i].status === "success" ? (src[i].result as Address) : null));
    const [rounds, descs] = await Promise.all([
      evm.multicall({ allowFailure: true, contracts: sources.map((s) => ({ address: (s ?? oracle) as Address, abi: aggAbi, functionName: "latestRoundData" as const })) }),
      evm.multicall({ allowFailure: true, contracts: sources.map((s) => ({ address: (s ?? oracle) as Address, abi: aggAbi, functionName: "description" as const })) })
    ]);
    list.forEach((a, i) => {
      if (px[i].status !== "success" || syms[i].status !== "success") return;
      const sym = String(syms[i].result);
      const price = Number(px[i].result as bigint) / 1e8;
      if (!(price > 0)) return;
      const ref = refOf(sym, mids);
      const upd = rounds[i].status === "success" ? Number((rounds[i].result as readonly bigint[])[3]) : null;
      const age = upd && upd > 0 ? Math.max(0, now - upd) : null;
      const dev = ref ? price / ref - 1 : null;
      rows.push({ id: `${id}:${a.toLowerCase()}`, protocol: m.name, protocolId: id, asset: sym, assetAddress: a.toLowerCase(), oracle: (sources[i] ?? oracle) as Address, source: descs[i].status === "success" ? String(descs[i].result) : undefined, priceUsd: price, refUsd: ref, deviation: dev, ageSec: age, status: judge(dev, age, STABLE.test(sym) || /^PT-/i.test(sym)) });
    });
  }).map((p) => p.catch(() => {})));

  await Promise.all(Object.entries(FELIX.branches).map(async ([k, b]) => {
    const [live, last] = await Promise.all([
      felixPrice(evm as never, b.price).catch(() => 0n),
      evm.readContract({ address: b.price, abi: parseAbi(["function lastGoodPrice() view returns (uint256)"]), functionName: "lastGoodPrice" }).catch(() => 0n)
    ]);
    const price = Number(live || last) / 1e18;
    if (!(price > 0)) return;
    const ref = k === "kHYPE" ? null : mids[k === "BTC" ? "BTC" : "HYPE"] ?? null;
    const dev = ref ? price / ref - 1 : null;
    rows.push({ id: `felix:${k}`, protocol: "Felix", protocolId: "felix", asset: k, assetAddress: b.coll.toLowerCase(), oracle: b.price, source: live ? "live feed (fetchPrice)" : "last good price", priceUsd: price, refUsd: ref, deviation: dev, ageSec: null, status: judge(dev, null) });
  }).map((p) => p.catch(() => {})));

  const mm = await morphoMarkets().catch(() => []);
  const big = mm.filter((m) => m.liquidityUsd + 0 >= 0 && m.collateral.symbol && (HL[m.collateral.symbol.toUpperCase()] || STABLE.test(m.collateral.symbol)));
  const prices = await evm.multicall({ allowFailure: true, contracts: big.map((m) => ({ address: m.params.oracle, abi: morphoOracleAbi, functionName: "price" as const })) });
  big.forEach((m, i) => {
    if (prices[i].status !== "success") return;
    // Morpho oracle: loan units per collateral unit × 1e36, adjusted for decimals.
    const loanPerColl = (Number(prices[i].result as bigint) / 1e36) * 10 ** (m.collateral.decimals - m.loan.decimals);
    const loanRef = refOf(m.loan.symbol, mids), collRef = refOf(m.collateral.symbol, mids);
    if (!loanRef || !collRef) return;
    const price = loanPerColl * loanRef;
    const dev = price / collRef - 1;
    rows.push({ id: `morpho:${m.id}`, protocol: "Morpho", protocolId: "morpho", asset: m.collateral.symbol, market: `${m.collateral.symbol}/${m.loan.symbol} · ${Math.round(m.lltv * 1000) / 10}%`, oracle: m.params.oracle, priceUsd: price, refUsd: collRef, deviation: dev, ageSec: null, status: judge(dev, null) });
  });

  const rank = { bad: 0, watch: 1, ok: 2 } as const;
  return rows.sort((a, b) => rank[a.status] - rank[b.status] || a.protocol.localeCompare(b.protocol) || a.asset.localeCompare(b.asset));
}

// ---- incidents -------------------------------------------------------------------------------------------------
const STATE = "oracles/state-v1.json";
export type OracleIncident = { id: string; protocol: string; asset: string; market?: string; from: number; to?: number; worstDeviation: number | null; maxAgeSec: number | null };
type State = { bad: Record<string, number>; open: Record<string, OracleIncident>; history: OracleIncident[] };
const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
async function readState(): Promise<State> {
  if (!hasBlob()) return { bad: {}, open: {}, history: [] };
  try {
    const r = await get(STATE, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return { bad: {}, open: {}, history: [] };
    return (await new Response(r.stream).json()) as State;
  } catch { return { bad: {}, open: {}, history: [] }; }
}
export async function oracleIncidents() { const s = await readState(); return { open: Object.values(s.open), history: s.history }; }

/** One monitoring pass. Returns rows and new incidents as events (for the same push path as parameter changes). */
export async function monitorOracles(): Promise<{ rows: OracleRow[]; events: ParamEvent[] }> {
  const rows = await readOracles();
  if (!hasBlob() || !rows.length) return { rows, events: [] };
  const s = await readState();
  const now = Date.now();
  const events: ParamEvent[] = [];
  for (const r of rows) {
    if (r.status === "bad") {
      s.bad[r.id] = (s.bad[r.id] ?? 0) + 1;
      const inc = s.open[r.id];
      if (inc) {
        if (r.deviation != null && (inc.worstDeviation == null || Math.abs(r.deviation) > Math.abs(inc.worstDeviation))) inc.worstDeviation = r.deviation;
        if (r.ageSec != null) inc.maxAgeSec = Math.max(inc.maxAgeSec ?? 0, r.ageSec);
      } else if (s.bad[r.id] >= 2) {
        s.open[r.id] = { id: r.id, protocol: r.protocol, asset: r.asset, market: r.market, from: now, worstDeviation: r.deviation, maxAgeSec: r.ageSec };
        const what = r.deviation != null && Math.abs(r.deviation) >= DEV_BAD ? `${(r.deviation * 100).toFixed(1)}% from Hyperliquid ($${r.priceUsd.toFixed(2)} vs $${r.refUsd?.toFixed(2)})` : `not updated for ${Math.round((r.ageSec ?? 0) / 3600)} h`;
        events.push({ at: now, protocol: r.protocol, protocolId: r.protocolId, subject: r.asset, asset: r.assetAddress, field: "Oracle price", from: "in line", to: what, kind: "risk" });
      }
    } else {
      s.bad[r.id] = 0;
      const inc = s.open[r.id];
      if (inc) { delete s.open[r.id]; s.history = [{ ...inc, to: now }, ...s.history].slice(0, 60); }
    }
  }
  await put(STATE, JSON.stringify(s), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" }).catch(() => {});
  return { rows, events };
}
