"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { PageTitle, Skeleton } from "@/components/app/ui";
import WalletButton from "@/components/app/WalletButton";
import type { YearReport } from "@/lib/report";
import { usd } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
const tone = (n: number) => (n > 0 ? "var(--ok-fg)" : n < 0 ? "var(--err-fg)" : "var(--ink)");
const date = (t: number) => new Date(t).toISOString().slice(0, 10);

function Card({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="card report-card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>{label}</div>
      <div className="num" style={{ fontSize: 22, fontWeight: 600, color }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: "var(--muted)" }}>{sub}</div>}
    </div>
  );
}

function csv(r: YearReport) {
  const rows: (string | number)[][] = [["section", "item", "date_or_month", "value_usd", "detail"]];
  rows.push(["summary", "perps_realized_pnl", String(r.year), r.perps.realizedPnl.toFixed(2), ""], ["summary", "perps_fees", String(r.year), (-r.perps.fees).toFixed(2), ""], ["summary", "perps_funding", String(r.year), r.perps.funding.toFixed(2), ""], ["summary", "lending_net_interest_estimate", String(r.year), r.lending.netInterestUsd.toFixed(2), `${r.lending.trackedDays} tracked days`]);
  for (const m of r.perps.byMonth) rows.push(["perps_month", "pnl", m.month, m.pnl.toFixed(2), `fees ${m.fees.toFixed(2)}; funding ${m.funding.toFixed(2)}`]);
  for (const c of r.perps.byCoin) rows.push(["perps_coin", c.coin, String(r.year), c.pnl.toFixed(2), `fees ${c.fees.toFixed(2)}; funding ${c.funding.toFixed(2)}; volume ${c.volume.toFixed(2)}`]);
  for (const l of r.liquidations) rows.push(["liquidation", l.protocol, date(l.approxTime), "", `tx ${l.tx}`]);
  for (const a of r.lending.actions) rows.push(["lending_action", `${a.lender} ${a.kind}`, date(a.time), "", `${a.amount} ${a.symbol}; tx ${a.hash}`]);
  for (const a of r.automated ?? []) rows.push(["automated_action", a.job, date(a.time), "", `${a.action}; tx ${a.hash}`]);
  return rows;
}

export default function ReportPage() {
  const { address } = useAccount();
  const [mounted, setMounted] = useState(false);
  const [wallet, setWallet] = useState<string | null>(null);
  const thisYear = new Date().getUTCFullYear();
  const [year, setYear] = useState(thisYear);
  useEffect(() => { setMounted(true); const a = new URLSearchParams(window.location.search).get("address"); if (a && /^0x[0-9a-fA-F]{40}$/.test(a)) setWallet(a); }, []);
  const who = wallet ?? address ?? null;
  const q = useQuery({
    queryKey: ["report", who, year],
    enabled: !!who,
    staleTime: 600_000,
    queryFn: async () => { const r = await fetch(`/api/report?wallet=${who}&year=${year}`); if (!r.ok) throw new Error(r.status === 429 ? "Too many reports at once; try again in a minute." : "Report unavailable"); return (await r.json()) as YearReport; }
  });
  const r = q.data;
  const perpsNet = r ? r.perps.realizedPnl - r.perps.fees + r.perps.funding : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{`@media print { header, nav, .no-print { display: none !important; } body { background: #fff !important; } .card { box-shadow: none !important; border: 1px solid #ddd; break-inside: avoid; } }`}</style>
      <PageTitle eyebrow="Yearly report" title={<>Your year, <em className="grad">in numbers.</em></>} sub="Perps, funding, lending interest and liquidations for one wallet and one calendar year (UTC). Download it as CSV or print it to PDF." />
      {mounted && !who && <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><span style={{ fontSize: 14 }}>Connect a wallet to build its report.</span><WalletButton /></div>}
      {who && (
        <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {[thisYear, thisYear - 1, thisYear - 2].filter((y) => y >= 2024).map((y) => <button key={y} onClick={() => setYear(y)} aria-pressed={year === y} style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, background: year === y ? "var(--navy)" : "var(--surface)", color: year === y ? "var(--on-navy)" : "var(--ink)", boxShadow: year === y ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{y}</button>)}
          <span style={{ flexGrow: 1 }} />
          {r && <button onClick={() => downloadCsv(`amphora-report-${r.year}-${r.wallet.slice(0, 8)}.csv`, csv(r))} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 14 }}>Download CSV</button>}
          {r && <button onClick={() => window.print()} className="btn btn-dark" style={{ minHeight: 40, padding: "0 14px", fontSize: 14 }}>Save as PDF</button>}
        </div>
      )}
      {who && q.isLoading && <><Skeleton h={90} /><Skeleton h={220} /></>}
      {q.error && <div className="card" style={{ fontSize: 14, color: "var(--err-fg)" }}>{String((q.error as Error).message)}</div>}
      {r && (
        <>
          <div className="num" style={{ fontSize: 13, color: "var(--muted)" }}>{r.wallet} · {date(r.from)} to {date(r.to)} · generated {new Date(r.generatedAt).toISOString().slice(0, 16).replace("T", " ")} UTC</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <Card label="Perps realized PnL" value={signed(r.perps.realizedPnl)} color={tone(r.perps.realizedPnl)} sub={`${r.perps.fills.toLocaleString("en-US")} fills · ${usd(r.perps.volumeUsd, true)} volume`} />
            <Card label="Trading fees" value={signed(-r.perps.fees)} color={tone(-r.perps.fees)} />
            <Card label="Funding" value={signed(r.perps.funding)} color={tone(r.perps.funding)} />
            <Card label="Perps net" value={signed(perpsNet)} color={tone(perpsNet)} sub="PnL − fees + funding" />
            <Card label="Lending interest (est.)" value={signed(r.lending.netInterestUsd)} color={tone(r.lending.netInterestUsd)} sub={r.lending.trackedDays ? `${r.lending.trackedDays} days tracked from ${r.lending.firstDay}` : "not tracked this year"} />
            <Card label="Liquidations" value={String(r.liquidations.length)} color={r.liquidations.length ? "var(--err-fg)" : undefined} sub="HyperLend, HypurrFi, Morpho" />
          </div>
          {!r.perps.complete && <div className="card" style={{ fontSize: 13, color: "var(--warn-fg)", background: "var(--warn-bg)" }}>This wallet traded more than the report can page through in one go, so perps totals cover the earliest part of the year only. Export from Hyperliquid for the full list.</div>}
          {r.perps.byMonth.length > 0 && (
            <div className="card" style={{ overflowX: "auto" }}>
              <div className="label">Perps by month</div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 420, marginTop: 8 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Month", "Realized PnL", "Fees", "Funding", "Net"].map((h) => <th key={h} style={{ padding: "6px 8px" }}>{h}</th>)}</tr></thead>
                <tbody>{r.perps.byMonth.map((m) => { const n = m.pnl - m.fees + m.funding; return (
                  <tr key={m.month} style={{ borderTop: "1px solid var(--line)" }}><td style={{ padding: 8 }}>{m.month}</td><td className="num" style={{ padding: 8, color: tone(m.pnl) }}>{signed(m.pnl)}</td><td className="num" style={{ padding: 8 }}>{signed(-m.fees)}</td><td className="num" style={{ padding: 8, color: tone(m.funding) }}>{signed(m.funding)}</td><td className="num" style={{ padding: 8, fontWeight: 600, color: tone(n) }}>{signed(n)}</td></tr>); })}</tbody>
              </table>
            </div>
          )}
          {r.perps.byCoin.length > 0 && (
            <div className="card" style={{ overflowX: "auto" }}>
              <div className="label">Perps by market</div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 480, marginTop: 8 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Market", "Volume", "Realized PnL", "Fees", "Funding"].map((h) => <th key={h} style={{ padding: "6px 8px" }}>{h}</th>)}</tr></thead>
                <tbody>{r.perps.byCoin.slice(0, 25).map((c) => (
                  <tr key={c.coin} style={{ borderTop: "1px solid var(--line)" }}><td style={{ padding: 8, fontWeight: 600 }}>{c.coin}</td><td className="num" style={{ padding: 8 }}>{usd(c.volume, true)}</td><td className="num" style={{ padding: 8, color: tone(c.pnl) }}>{signed(c.pnl)}</td><td className="num" style={{ padding: 8 }}>{signed(-c.fees)}</td><td className="num" style={{ padding: 8, color: tone(c.funding) }}>{signed(c.funding)}</td></tr>))}</tbody>
              </table>
            </div>
          )}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="label">Lending</div>
            <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>
              {r.lending.trackedDays ? <>Net interest is estimated from Amphora&apos;s daily snapshots of this wallet&apos;s positions ({r.lending.trackedDays} days this year): each day&apos;s net rate on what you supplied minus what you borrowed. Tracked value went from {usd(r.lending.worthStart ?? 0)} to {usd(r.lending.worthEnd ?? 0)}.</> : <>Amphora did not track this wallet&apos;s lending this year. Snapshots start when the wallet is opened on the dashboard or has a weekly summary on.</>}
            </div>
            {r.liquidations.map((l) => <a key={l.tx} href={`https://hyperevmscan.io/tx/${l.tx}`} target="_blank" rel="noopener" className="num" style={{ fontSize: 13, color: "var(--err-fg)" }}>Liquidated on {l.protocol} · about {date(l.approxTime)} · block {l.block.toLocaleString("en-US")}</a>)}
            {r.lending.actionsEnabled ? (r.lending.actions.length > 0 && <div className="num" style={{ fontSize: 13, color: "var(--muted)" }}>{r.lending.actions.length} lending actions on HyperLend and HypurrFi this year (in the CSV).</div>) : <div style={{ fontSize: 12, color: "var(--muted)" }}>Itemized supply, borrow and repay actions appear here once Amphora has an explorer key configured.</div>}
          </div>
          {(r.automated?.length ?? 0) > 0 && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="label">Done automatically · {r.automated.length}</div>
              <div style={{ fontSize: 13, color: "var(--muted)" }}>Transactions Amphora&apos;s keepers sent for this wallet under the rules you set (also in the CSV).</div>
              {r.automated.slice(0, 20).map((a) => <a key={a.hash} href={`https://hyperevmscan.io/tx/${a.hash}`} target="_blank" rel="noopener" style={{ fontSize: 13 }}>{date(a.time)} · {a.action}</a>)}
            </div>
          )}
          <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.6 }}>For your own records, not tax advice. Hyperliquid figures come from Hyperliquid&apos;s API; lending interest is an estimate; liquidation dates are approximate (from block numbers). Check with your accountant for how your country treats each item. <Link prefetch={false} href="/app/history">History</Link></p>
        </>
      )}
    </div>
  );
}
