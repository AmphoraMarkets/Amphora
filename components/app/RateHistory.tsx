"use client";
import { useQuery } from "@tanstack/react-query";
import { Logo } from "../Logo";

const COLORS: Record<string, string> = { hyperlend: "#22B39A", hypurrfi: "#8B7CF6", felix: "#F2A23A" };

/** 30-day borrow APY per lender, recorded by Amphora. */
export default function RateHistory({ borrow, live }: { borrow: string; live: { id: string; name: string; apy: number }[] }) {
  const q = useQuery({
    queryKey: ["rate-history", borrow],
    queryFn: async () => (await (await fetch(`/api/rates/history?borrow=${borrow}`)).json()) as { series: { id: string; name: string; points: [number, number][] }[] },
    staleTime: 300_000
  });
  const now = Date.now();
  const series = (q.data?.series ?? []).map((s) => ({ ...s, points: [...s.points, ...(live.find((l) => l.id === s.id) ? [[now, live.find((l) => l.id === s.id)!.apy] as [number, number]] : [])] }));
  for (const l of live) if (!series.some((s) => s.id === l.id)) series.push({ id: l.id, name: l.name, points: [[now, l.apy]] });
  const all = series.flatMap((s) => s.points);
  const t0 = Math.min(now - 3600_000, ...all.map((p) => p[0]));
  const hi = Math.max(1, ...all.map((p) => p[1])) * 1.15;
  const W = 300, H = 110;
  const x = (t: number) => ((t - t0) / (now - t0 || 1)) * W;
  const y = (v: number) => H - (v / hi) * (H - 8);
  const days = Math.max(0, (now - t0) / 86400_000);
  const building = days < 29;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Borrow {borrow} · rate history</div>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>{building ? `${days < 1 ? "<1" : Math.floor(days)} of 30 days` : "30 days"}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={`Borrow ${borrow} APY by lender`} style={{ background: "var(--surface-3)", borderRadius: 12 }}>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        {series.map((s) => s.points.length > 1 ? (
          <path key={s.id} d={s.points.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(" ")} fill="none" stroke={COLORS[s.id] ?? "#14213D"} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        ) : s.points[0] ? <circle key={s.id} cx={x(s.points[0][0])} cy={y(s.points[0][1])} r="3" fill={COLORS[s.id] ?? "#14213D"} /> : null)}
      </svg>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {series.map((s) => {
          const vals = s.points.map((p) => p[1]);
          const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
          return (
            <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <span aria-hidden style={{ width: 10, height: 3, borderRadius: 2, background: COLORS[s.id] ?? "#14213D" }} />
              <Logo name={s.name} size={16} />{s.name}
              <span className="num" style={{ color: "var(--muted)" }}>avg {avg.toFixed(2)}%</span>
            </span>
          );
        })}
      </div>
      {building && <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Amphora records every lender&apos;s rate every 30 minutes. The chart fills in as history builds up to 30 days.</div>}
    </div>
  );
}
