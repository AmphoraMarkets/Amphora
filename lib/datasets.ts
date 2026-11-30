import { readRates } from "./rateHistory";
import { gradeHistory, grades } from "./grades";
import { badDebtHistory } from "./badDebt";
import { readIndex } from "./borrowerIndex";
import { paramFeed } from "./paramWatch";
import { oracleIncidents } from "./oracles";
import { readWeeks } from "./weekly";

/**
 * Data hub: Amphora's own recorded history as plain tables (CSV or JSON). Each set is built from data Amphora
 * collects on its schedules, so it only goes back as far as Amphora has been recording it.
 */
export type Dataset = { id: string; title: string; description: string; columns: string[]; rows: () => Promise<(string | number)[][]> };
const iso = (ms: number) => new Date(ms).toISOString();

export const DATASETS: Dataset[] = [
  {
    id: "rates", title: "Borrow and supply rates", description: "APY of every lender, pool and vault Amphora tracks on HyperEVM, sampled every few hours for the last 90 days. Borrow series are against HYPE collateral.",
    columns: ["time_utc", "series", "side", "asset", "where", "name", "apy_pct"],
    rows: async () => {
      const s = await readRates();
      const names = (s as unknown as { _names?: Record<string, string> })._names ?? {};
      const out: (string | number)[][] = [];
      for (const [k, pts] of Object.entries(s)) {
        if (k === "_names" || !Array.isArray(pts)) continue;
        const parts = k.split(":");
        const side = parts[0] === "supply" ? "supply" : "borrow";
        const asset = side === "supply" ? parts[1] : parts[0], where = side === "supply" ? parts.slice(2).join(":") : parts[1];
        for (const [t, apy] of pts as [number, number][]) out.push([iso(t), k, side, asset, where, names[where] ?? where, apy]);
      }
      return out.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    }
  },
  {
    id: "grades", title: "Safety grades", description: "Daily A–D safety score (0–100) of every lender, Morpho market and vault, plus today's grades with their checks in the JSON form.",
    columns: ["date", "key", "name", "score"],
    rows: async () => {
      const [h, now] = await Promise.all([gradeHistory(), grades().catch(() => [])]);
      const names = new Map(now.map((g) => [g.key, g.name]));
      return h.flatMap((d) => Object.entries(d.s).map(([k, v]) => [d.d, k, names.get(k) ?? k, v]));
    }
  },
  {
    id: "bad-debt", title: "Bad debt", description: "Daily total shortfall (debt above collateral value) on HyperLend, HypurrFi and Morpho from Amphora's borrower index.",
    columns: ["date", "total_usd", "by_protocol_json"],
    rows: async () => (await badDebtHistory()).map((d) => [d.d, Math.round(d.total), JSON.stringify(d.byProtocol)])
  },
  {
    id: "liquidations", title: "Liquidations", description: "Liquidations seen by Amphora's event index on HyperLend, HypurrFi and Morpho (raw token amounts as emitted).",
    columns: ["block", "protocol", "market_or_collateral", "borrower", "debt_asset", "amount_raw", "tx"],
    rows: async () => ((await readIndex())?.liqs ?? []).map((l) => [l.block, l.protocol, l.market, l.borrower, l.debtAsset, l.amount, l.tx])
  },
  {
    id: "changes", title: "Parameter changes", description: "Risk-setting changes by lenders and vault curators detected by Amphora (LTV, thresholds, caps, freezes, fees, allocations).",
    columns: ["time_utc", "protocol", "subject", "field", "from", "to", "kind"],
    rows: async () => (await paramFeed()).events.map((e) => [iso(e.at), e.protocol, e.subject, e.field, e.from, e.to, e.kind])
  },
  {
    id: "oracle-incidents", title: "Oracle incidents", description: "Periods when a lender's oracle drifted from Hyperliquid's price or went stale, with the worst deviation seen.",
    columns: ["id", "protocol", "asset", "market", "from_utc", "to_utc", "worst_deviation", "max_age_sec"],
    rows: async () => { const s = await oracleIncidents(); return [...s.history, ...s.open].map((i) => [i.id, i.protocol, i.asset, i.market ?? "", iso(i.from), i.to ? iso(i.to) : "", i.worstDeviation ?? "", i.maxAgeSec ?? ""]); }
  },
  {
    id: "weekly", title: "Weekly reports", description: "Every frozen State of HyperEVM Credit issue: bad debt, oracles off, risk changes, cheapest USDC borrow and HYPE cascade.",
    columns: ["week", "bad_debt_usd", "oracles_off", "risk_changes", "best_usdc_borrow_apy", "hype_sold_at_minus20_usd", "hype_outruns_book_at"],
    rows: async () => (await readWeeks()).map((w) => [w.id, Math.round(w.badDebt.total), w.oracles.off, w.params.risk, w.rates.borrowUsdc?.apy ?? "", w.cascade.find((c) => c.coin === "HYPE")?.at20 ?? "", w.cascade.find((c) => c.coin === "HYPE")?.overAt ?? ""])
  }
];
