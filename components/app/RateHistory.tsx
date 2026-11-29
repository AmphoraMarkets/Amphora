"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Logo } from "../Logo";

const COLORS: Record<string, string> = { hyperlend: "#22B39A", hypurrfi: "#8B7CF6", felix: "#F2A23A", "morpho-blue": "#2E6BFF", "euler-v2": "#E0526B" };
const PALETTE = ["#14213D", "#2E6BFF", "#E0526B", "#0E8F7E", "#B4690E", "#6B5BD6"];
const RANGES = [7, 30, 90] as const;

/** Borrow APY per lender (or supply APY per pool/vault) recorded by Amphora, over 7, 30 or 90 days. */
export default function RateHistory({ borrow, supply, live }: { borrow?: string; supply?: string; live: { id: string; name: string; apy: number }[] }) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const asset = supply ?? borrow ?? "USDC";
  const q = useQuery({
    queryKey: ["rate-history", supply ? "s" : "b", asset, days],
    queryFn: async () => (await (await fetch(`/api/rates/history?${supply ? "supply" : "borrow"}=${asset}&days=${days}`)).json()) as { series: { id: string; name: string; points: [number, number][] }[] },
    staleTime: 300_000
  });
  const now = Date.now();
  const series = (q.data?.series ?? []).filter((s) => !supply || live.some((l) => l.id === s.id)).map((s) => ({ ...s, points: [...s.points, ...(live.find((l) => l.id === s.id) ? [[now, live.find((l) => l.id === s.id)!.apy] as [number, number]] : [])] }));
  for (const l of live) if (!series.some((s) => s.id === l.id)) series.push({ id: l.id, name: l.name, points: [[now, l.apy]] });
  const all = series.flatMap((s) => s.points);
  const t0 = Math.max(now - days * 86400_000, Math.min(now - 3600_000, ...all.map((p) => p[0])));
  const hi = Math.max(1, ...all.map((p) => p[1])) * 1.15;
  const W = 300, H = 110;
  const x = (t: number) => ((t - t0) / (now - t0 || 1)) * W;
  const y = (v: number) => H - (v / hi) * (H - 8);
  const have = Math.max(0, (now - t0) / 86400_000);
  const building = have < days - 1;
  const color = (id: string, i: number) => COLORS[id] ?? PALETTE[i % PALETTE.length];
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">{supply ? `Lend ${asset}` : `Borrow ${asset}`} · rate history</div>
        <span role="group" aria-label="Range" style={{ display: "inline-flex", gap: 4 }}>
          {RANGES.map((r) => <button key={r} onClick={() => setDays(r)} aria-pressed={days === r} style={{ border: 0, cursor: "pointer", borderRadius: 999, padding: "4px 10px", minHeight: 32, fontSize: 12, fontWeight: 600, background: days === r ? "var(--navy)" : "var(--surface-2)", color: days === r ? "var(--on-navy)" : "var(--ink-2)" }}>{r}d</button>)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={`${supply ? "Supply" : "Borrow"} ${asset} APY history`} style={{ background: "var(--surface-3)", borderRadius: 12 }}>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        {series.map((s, i) => s.points.length > 1 ? (
          <path key={s.id} d={s.points.filter((p) => p[0] >= t0).map((p, j) => `${j ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(" ")} fill="none" stroke={color(s.id, i)} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        ) : s.points[0] ? <circle key={s.id} cx={x(s.points[0][0])} cy={y(s.points[0][1])} r="3" fill={color(s.id, i)} /> : null)}
      </svg>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {series.map((s, i) => {
          const vals = s.points.filter((p) => p[0] >= t0).map((p) => p[1]);
          const lo = Math.min(...vals), top = Math.max(...vals);
          const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
          return (
            <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <span aria-hidden style={{ width: 10, height: 3, borderRadius: 2, background: color(s.id, i) }} />
              <Logo name={s.name} size={16} />{s.name}
              <span className="num" style={{ color: "var(--muted)" }}>avg {avg.toFixed(2)}%{vals.length > 2 ? ` · ${lo.toFixed(1)}–${top.toFixed(1)}%` : ""}</span>
            </span>
          );
        })}
      </div>
      {building && <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Amphora records every lender&apos;s rate every 30 minutes. The chart fills in as history builds up (kept for 90 days).</div>}
    </div>
  );
}
