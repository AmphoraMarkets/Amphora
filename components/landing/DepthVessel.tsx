"use client";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { pct, usd } from "@/lib/format";

type Row = { coin: string; safeLtv: number; tier: string; depth: { band: number; bidUsd: number }[] };

// The vessel, drawn in a 560×480 box: body spans y 118 (100%) to y 448 (0%).
const BODY = "M176 112 C128 128 84 186 84 262 C84 344 142 410 200 450 C258 410 316 344 316 262 C316 186 272 128 224 112 Z";
const TOP = 118, BOTTOM = 448;
const BAND_LABEL: Record<number, string> = { 0.005: "within 0.5%", 0.01: "within 1%", 0.02: "within 2%", 0.05: "within 5%" };
// Nearest to the price sits on top, in the palest glaze; deeper bands darken toward the base.
const GLAZE = ["#B9EEDF", "#6FD6BF", "#2FB49B", "#167565"];

/**
 * The hero: a vessel filled to the market's live safe LTV, its liquid layered by how much the order book can absorb
 * at each distance from the price. Pick a market and it refills.
 */
/** A number that eases to its new value when live data moves, so a refresh reads as the market moving, not a flicker. */
function useTween(value: number, ms = 900) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || !Number.isFinite(value)) { from.current = value; setV(value); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { from.current = value; setV(value); return; }
    const t0 = performance.now(); let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - k, 3); setV(start + (value - start) * e); if (k < 1) raf = requestAnimationFrame(step); else from.current = value; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}
const Num = ({ value, fmt }: { value: number; fmt: (n: number) => string }) => <>{fmt(useTween(value))}</>;

export default function DepthVessel({ rows: initial }: { rows: Row[] }) {
  const [rows, setRows] = useState(initial);
  const [coin, setCoin] = useState(initial.find((r) => r.coin === "HYPE")?.coin ?? initial[0]?.coin);
  const [risen, setRisen] = useState(false);
  // Refresh from the public API every minute while the tab is visible; the vessel eases to the new level.
  useEffect(() => {
    const coins = new Set(initial.map((r) => r.coin));
    const pull = async () => {
      if (document.hidden) return;
      try {
        const d = (await (await fetch("/api/v1/risk")).json()) as { assets?: Row[] };
        const next = (d.assets ?? []).filter((a) => coins.has(a.coin) && a.safeLtv > 0);
        if (next.length) setRows(initial.map((r) => next.find((n) => n.coin === r.coin) ?? r));
      } catch { /* keep the last numbers */ }
    };
    const t = setInterval(pull, 60_000);
    return () => clearInterval(t);
  }, [initial]);
  const r = rows.find((x) => x.coin === coin) ?? rows[0];
  useEffect(() => { setRisen(false); const t = setTimeout(() => setRisen(true), 60); return () => clearTimeout(t); }, [coin]);
  if (!r) return null;

  const span = BOTTOM - TOP;
  const surface = BOTTOM - r.safeLtv * span;
  const cum = r.depth.map((d) => d.bidUsd);
  const parts = cum.map((v, i) => Math.max(0, v - (i ? cum[i - 1] : 0)));
  const total = parts.reduce((a, b) => a + b, 0) || 1;
  const liquid = BOTTOM - surface;
  // Layers from the surface down, each as tall as its share of the depth (with a floor so thin bands stay visible).
  const shares = parts.map((p) => Math.max(0.08, p / total));
  const norm = shares.reduce((a, b) => a + b, 0);
  let y = surface;
  const layers = shares.map((s, i) => { const h = (s / norm) * liquid; const L = { y, h, i }; y += h; return L; });

  return (
    <figure className="dv" aria-label={`${r.coin}: safe loan-to-value ${pct(r.safeLtv, 0)}, set from live order-book depth`} style={{ margin: 0 }}>
      <svg viewBox="-90 0 660 480" width="100%" role="img" aria-hidden="true" style={{ display: "block", overflow: "visible" }}>
        <defs>
          <clipPath id="dv-body"><path d={BODY} /></clipPath>
          <linearGradient id="dv-glass" x1="0" x2="1">
            <stop offset="0" stopColor="var(--dv-glass-a)" /><stop offset="0.55" stopColor="var(--dv-glass-b)" /><stop offset="1" stopColor="var(--dv-glass-a)" />
          </linearGradient>
        </defs>
        {/* handles and neck */}
        <path d="M178 66 C132 62 112 92 120 150" fill="none" stroke="var(--dv-line)" strokeWidth="7" strokeLinecap="round" />
        <path d="M222 66 C268 62 288 92 280 150" fill="none" stroke="var(--dv-line)" strokeWidth="7" strokeLinecap="round" />
        <rect x="176" y="48" width="48" height="70" rx="6" fill="url(#dv-glass)" stroke="var(--dv-line)" strokeWidth="3" />
        <rect x="164" y="38" width="72" height="14" rx="7" fill="var(--dv-line)" />
        <path d={BODY} fill="url(#dv-glass)" />
        <g clipPath="url(#dv-body)">
          <g className="dv-liquid" style={{ transform: `translateY(${risen ? 0 : liquid + 4}px)` }}>
            {layers.map((l) => <rect key={l.i} x="60" y={l.y} width="280" height={l.h + 0.6} fill={GLAZE[l.i]} />)}
            <path d={`M60 ${surface} Q 130 ${surface - 7} 200 ${surface} T 340 ${surface}`} fill={GLAZE[0]} />
          </g>
        </g>
        <path d={BODY} fill="none" stroke="var(--dv-line)" strokeWidth="3" />
        <path d="M118 210 C112 250 118 300 140 340" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="5" strokeLinecap="round" />

        {/* safe LTV mark at the surface */}
        <g className="dv-fade" style={{ opacity: risen ? 1 : 0 }}>
          <line x1="40" x2="84" y1={surface} y2={surface} stroke="var(--dv-ink)" strokeWidth="1.5" strokeDasharray="3 4" />
          <text x="38" y={surface - 12} textAnchor="end" className="dv-big"><Num value={r.safeLtv} fmt={(n) => pct(n, 0)} /></text>
          <text x="38" y={surface + 20} textAnchor="end" className="dv-small">safe LTV</text>
        </g>

        {/* depth bands, labelled on the right */}
        <g key={r.coin} className="dv-fade" style={{ opacity: risen ? 1 : 0 }}>
          {layers.map((l) => {
            const ly = TOP + 40 + l.i * 74, my = l.y + l.h / 2;
            return (
              <g key={l.i}>
                <path d={`M300 ${my} L 352 ${my} L 372 ${ly}`} fill="none" stroke="var(--dv-rule)" strokeWidth="1" />
                <circle cx="300" cy={my} r="3" fill={GLAZE[l.i]} />
                <text x="380" y={ly - 4} className="dv-num"><Num value={cum[l.i]} fmt={(n) => usd(n, true)} /></text>
                <text x="380" y={ly + 16} className="dv-small">bids {BAND_LABEL[r.depth[l.i].band] ?? ""}</text>
              </g>
            );
          })}
        </g>
      </svg>
      <div role="group" aria-label="Market" style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 8 }}>
        {rows.map((x) => (
          <button key={x.coin} onClick={() => setCoin(x.coin)} aria-pressed={x.coin === coin} className="dv-chip">
            <Logo name={x.coin} size={18} />{x.coin}
          </button>
        ))}
      </div>
    </figure>
  );
}
