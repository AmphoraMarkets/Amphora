"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { NetSummary } from "@/lib/net";
import type { Point } from "@/lib/portfolioHistory";
import { downloadCsv } from "@/lib/csv";
import { pct, usd } from "@/lib/format";
import { Icon } from "../Icon";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;

/** One number for the whole wallet: interest earned minus interest paid, per month, with a CSV of every line. */
export default function NetInterest({ wallet }: { wallet: `0x${string}` }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["net", wallet], queryFn: async () => (await (await fetch(`/api/net?user=${wallet}`)).json()) as NetSummary & { history?: Point[]; accruedUsd?: number }, refetchInterval: 120_000 });
  const d = q.data;
  if (q.isLoading) return <div className="shim" style={{ height: 110, borderRadius: 18 }} />;
  if (!d?.lines?.length) return null;
  const color = d.netMonthUsd >= 0 ? "var(--ok-fg)" : "var(--err-fg)";
  function exportCsv() {
    const day = new Date().toISOString().slice(0, 10);
    downloadCsv(`amphora-interest-${day}.csv`, [
      ["date", "wallet", "source", "side", "asset", "amount", "usd_value", "apy_pct", "interest_usd_per_year", "interest_usd_per_month"],
      ...d!.lines.map((l) => [day, wallet, l.source, l.side, l.asset, l.amount.toFixed(6), l.usd.toFixed(2), l.apy.toFixed(3), (l.side === "borrow" ? -l.yearlyUsd : l.yearlyUsd).toFixed(2), ((l.side === "borrow" ? -l.yearlyUsd : l.yearlyUsd) / 12).toFixed(2)]),
      [day, wallet, "TOTAL", "net", "", "", "", "", d!.netYearUsd.toFixed(2), d!.netMonthUsd.toFixed(2)]
    ]);
  }
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Net interest</div>
        <button onClick={exportCsv} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="download" size={14} />CSV</button>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: "2px 8px", flexWrap: "wrap" }}>
        <span className="num" style={{ fontSize: Math.abs(d.netMonthUsd) >= 10_000 ? 26 : 30, fontWeight: 600, color, whiteSpace: "nowrap" }}>{signed(Math.round(d.netMonthUsd))}</span>
        <span style={{ fontSize: 14, color: "var(--muted)" }}>per month at today&apos;s rates</span>
      </div>
      <div className="num" style={{ display: "flex", gap: 14, fontSize: 13, color: "var(--ink-2)" }}>
        <span>Earn {usd(d.earnYearUsd / 12)}/mo</span><span>Pay {usd(d.costYearUsd / 12)}/mo</span>
      </div>
      <WorthChart pts={d.history ?? []} now={d.netWorthUsd} accrued={d.accruedUsd ?? 0} />
      <button onClick={() => setOpen(!open)} aria-expanded={open} style={{ alignSelf: "flex-start", border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0 }}>{open ? "Hide breakdown" : `Breakdown · ${d.lines.length} lines`}</button>
      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {d.lines.map((l, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
              <span style={{ minWidth: 0 }}>{l.side === "earn" ? "Earn" : "Pay"} · {l.asset} on {l.source}<span style={{ color: "var(--muted)" }}> · {pct(l.apy / 100, 2)}</span></span>
              <span className="num" style={{ color: l.side === "earn" ? "var(--ok-fg)" : "var(--err-fg)", whiteSpace: "nowrap" }}>{signed((l.side === "earn" ? 1 : -1) * l.yearlyUsd / 12)}</span>
            </div>
          ))}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Estimate from live variable rates; it changes as rates move. Felix uses your chosen rate. Not tax advice.</p>
    </div>
  );
}

/** Net worth in lending, one point per day the wallet was seen, plus estimated interest since the first point. */
function WorthChart({ pts, now, accrued }: { pts: Point[]; now: number; accrued: number }) {
  const today = new Date().toISOString().slice(0, 10);
  const data = [...pts.filter((p) => p.d !== today), { d: today, worth: now, netYear: 0 }];
  if (data.length < 2) return <div style={{ fontSize: 12, color: "var(--muted)" }}>Net worth {usd(now, true)} · a daily chart builds up from today.</div>;
  const W = 320, H = 72, ys = data.map((p) => p.worth), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || Math.abs(hi) * 0.02 || 1;
  const x = (i: number) => (i / (data.length - 1)) * W, y = (v: number) => H - 6 - ((v - lo) / span) * (H - 12);
  const line = data.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.worth).toFixed(1)}`).join(" ");
  const change = now - data[0].worth;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
        <span>Net worth {usd(now, true)}</span>
        <span style={{ color: change >= 0 ? "var(--ok-fg)" : "var(--err-fg)" }}>{signed(change)} since {new Date(data[0].d).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Net worth over ${data.length} days`} preserveAspectRatio="none">
        <path d={`${line} L${W},${H} L0,${H} Z`} fill="var(--aqua)" opacity={0.15} />
        <path d={line} fill="none" stroke="var(--aqua-deep)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>Estimated interest since then: <b style={{ color: accrued >= 0 ? "var(--ok-fg)" : "var(--err-fg)" }}>{signed(accrued)}</b> (price moves excluded)</div>
    </div>
  );
}
