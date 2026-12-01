"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { HealthPoint } from "@/lib/healthHistory";

const COLORS = ["#1FB5A6", "#6E7BF2", "#E0954F", "#C25B9C", "#3C8DD8"];
const W = 520, H = 200, PAD = { l: 36, r: 8, t: 10, b: 24 };

/**
 * Health factor of each loan over the last days, one line per loan, with the liquidation line (1.0) and a 1.2 caution
 * line. Points come from hourly snapshots taken whenever this wallet's loans are read.
 */
export default function HealthHistory({ wallet, names, demo }: { wallet: string; names: Record<string, string>; demo?: HealthPoint[] }) {
  const [days, setDays] = useState(7);
  const q = useQuery({ queryKey: ["health-history", wallet], enabled: !demo, queryFn: async () => ((await (await fetch(`/api/health-history?user=${wallet}`)).json()).points ?? []) as HealthPoint[], staleTime: 300_000 });
  const data = demo ?? q.data;
  const pts = (data ?? []).filter((p) => Date.now() - p.t < days * 86400_000);
  const keys = [...new Set(pts.flatMap((p) => Object.keys(p.loans)))];
  const vals = pts.flatMap((p) => Object.values(p.loans));
  const hi = Math.min(4, Math.max(2, ...vals) * 1.05), lo = 0.9;
  const t0 = Date.now() - days * 86400_000, t1 = Date.now();
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (Math.min(v, hi) - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const low = keys.map((k) => ({ k, v: Math.min(...pts.map((p) => p.loans[k]).filter((v): v is number => v != null)) }));

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div className="label">Health over time</div>
        <div role="group" aria-label="Period" style={{ display: "flex", gap: 4 }}>
          {[7, 30].map((d) => <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} style={{ minHeight: 32, padding: "0 12px", borderRadius: 999, border: 0, cursor: "pointer", fontSize: 13, fontWeight: 600, background: days === d ? "var(--navy)" : "var(--surface-2)", color: days === d ? "var(--on-navy)" : "var(--ink)" }}>{d}d</button>)}
        </div>
      </div>
      {!demo && q.isLoading ? <div className="shim" style={{ height: 160, borderRadius: 14 }} /> : pts.length < 2 ? (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>History starts now. A point is saved each hour this wallet&apos;s loans are checked, here or by your alerts, and kept for 30 days.</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Health factor over ${days} days. Lowest: ${low.map((l) => `${names[l.k] ?? l.k} ${l.v.toFixed(2)}`).join(", ")}`} style={{ width: "100%", height: "auto" }}>
            {[1, 1.2, 1.5, 2, 3].filter((v) => v <= hi).map((v) => (
              <g key={v}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={v === 1 ? "#E0704F" : v === 1.2 ? "#F2B544" : "var(--line-2)"} strokeDasharray={v <= 1.2 ? "4 4" : undefined} strokeWidth={v <= 1.2 ? 1.5 : 1} />
                <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize="14" fill="var(--muted)">{v.toFixed(1)}</text>
              </g>
            ))}
            {keys.map((k, i) => {
              const d = pts.filter((p) => p.loans[k] != null).map((p, j) => `${j ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.loans[k]).toFixed(1)}`).join(" ");
              return <path key={k} d={d} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth={2} strokeLinejoin="round" />;
            })}
            <text x={PAD.l} y={H - 4} fontSize="14" fill="var(--muted)">{days} days ago</text>
            <text x={W - PAD.r} y={H - 4} fontSize="14" fill="var(--muted)" textAnchor="end">now</text>
          </svg>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 13 }}>
            {low.map((l, i) => (
              <span key={l.k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span aria-hidden style={{ width: 12, height: 3, borderRadius: 2, background: COLORS[i % COLORS.length] }} />
                {names[l.k] ?? l.k} <span className="num" style={{ color: l.v < 1.2 ? "var(--err-fg)" : "var(--muted)" }}>lowest {l.v.toFixed(2)}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
