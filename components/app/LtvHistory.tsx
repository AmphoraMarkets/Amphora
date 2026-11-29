"use client";
import { useQuery } from "@tanstack/react-query";
import { pct } from "@/lib/format";

type P = [number, number, number];

export default function LtvHistory({ coin, current }: { coin: string; current: number }) {
  const { data, isLoading } = useQuery({
    queryKey: ["hist", coin],
    queryFn: async () => (await (await fetch(`/api/history?coin=${encodeURIComponent(coin)}`)).json()) as { points: P[] },
    refetchInterval: 120_000
  });
  const pts = [...(data?.points ?? []), [Date.now(), current, 0] as P];
  const W = 300, H = 110;
  const t0 = Date.now() - 24 * 3600_000, t1 = Date.now();
  const x = (t: number) => ((t - t0) / (t1 - t0)) * W;
  const y = (v: number) => H - 8 - (v / 0.7) * (H - 16);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(" ");
  const area = pts.length > 1 ? `${path} L${x(pts[pts.length - 1][0])} ${H} L${x(pts[0][0])} ${H} Z` : "";
  const vals = pts.map((p) => p[1]);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const few = (data?.points.length ?? 0) < 2;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Safe LTV · last 24h</div>
        {!few && <span className="num" style={{ fontSize: 12, color: "var(--muted)" }}>range {pct(lo, 0)}–{pct(hi, 0)}</span>}
      </div>
      <div style={{ position: "relative", height: H + 20, borderRadius: 16, background: "linear-gradient(180deg, #F4FBF9, #fff)", overflow: "hidden" }}>
        <div aria-hidden style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(rgba(20,33,61,0.06) 1px, transparent 1px)", backgroundSize: "100% 33px" }} />
        {isLoading ? <div className="shim" style={{ position: "absolute", inset: 0 }} /> : (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H + 20} preserveAspectRatio="none" role="img" aria-label={`Safe LTV for ${coin} over the last 24 hours`} style={{ position: "absolute", inset: 0 }}>
            <defs><linearGradient id="lh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#22B39A" stopOpacity="0.3" /><stop offset="1" stopColor="#22B39A" stopOpacity="0" /></linearGradient></defs>
            {area && <path d={area} fill="url(#lh)" />}
            <path d={path} fill="none" stroke="#22B39A" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
      {few && !isLoading && <div style={{ fontSize: 12, color: "var(--muted)" }}>History is building: a new point is recorded every 15 minutes.</div>}
    </div>
  );
}
