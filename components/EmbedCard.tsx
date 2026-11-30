"use client";
import { useEffect, useState } from "react";
import type { RiskRow } from "@/lib/risk";
import { Logo } from "./Logo";
import { Mark } from "./Mark";

const fmtPct = (n: number) => `${(n * 100).toFixed(1)}%`;
const fmtUsd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${n.toFixed(0)}`);
const TIER: Record<string, [string, string]> = { Deep: ["#DDF5EF", "#0F6E5E"], Moderate: ["#E8E6FB", "#4B3FA6"], Thin: ["#FFF1D6", "#7A4E00"], "Too thin": ["#FDE7E2", "#9B2C16"] };

/** Live safe-LTV card that other sites embed in an iframe. */
export default function EmbedCard({ initial, theme, site }: { initial: RiskRow; theme: "light" | "dark"; site: string }) {
  const [r, setR] = useState(initial);
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const j = await (await fetch(`/api/risk/${encodeURIComponent(initial.coin)}`)).json();
        if (j.asset) setR(j.asset);
      } catch {}
    }, 15_000);
    return () => clearInterval(t);
  }, [initial.coin]);
  const dark = theme === "dark";
  const fg = dark ? "#F4F7F6" : "#14213D", muted = dark ? "#A9B4CC" : "#5B6B84";
  const bid2 = r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
  const [tb, tf] = TIER[r.tier] ?? TIER.Moderate;
  return (
    <a href={`${site}/app/markets/${r.coin}?ref=widget`} target="_blank" rel="noopener" style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10, padding: 16, boxSizing: "border-box", textDecoration: "none", color: fg, fontFamily: "var(--font-sans), system-ui, sans-serif", background: dark ? "linear-gradient(160deg,#14213D,#0B1426)" : "linear-gradient(160deg,#FFFFFF,#EEF8F6 60%,#F1EEFB)", border: `1px solid ${dark ? "rgba(255,255,255,0.12)" : "rgba(20,33,61,0.10)"}`, borderRadius: 18, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Logo name={r.coin} size={30} />
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>{r.coin}</div>
          <div style={{ fontSize: 10, color: muted, fontFamily: "var(--font-mono), monospace", letterSpacing: "0.14em", textTransform: "uppercase" }}>Safe LTV · live depth</div>
        </div>
        <span style={{ fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 99, background: tb, color: tf }}>{r.tier}</span>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span style={{ fontSize: 42, fontWeight: 760, letterSpacing: "-0.045em", lineHeight: 1 }}>{r.safeLtv ? fmtPct(r.safeLtv) : "—"}</span>
        <span style={{ fontSize: 12, color: muted }}>{r.safeLtv ? `liq. at ${fmtPct(r.liqThreshold)}` : "not borrowable"}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: dark ? "rgba(255,255,255,0.1)" : "rgba(20,33,61,0.08)" }}>
        <div style={{ width: `${(r.safeLtv / 0.7) * 100}%`, height: 6, borderRadius: 3, background: "linear-gradient(90deg,#5FD4C0,#22B39A)", transition: "width .6s" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, color: muted }}>
        <span style={{ fontFamily: "var(--font-mono), monospace" }}>Bids within 2%: {fmtUsd(bid2)}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: fg, fontWeight: 600 }}><Mark size={14} />amphora<span style={{ color: "#22B39A" }}>.</span></span>
      </div>
    </a>
  );
}
