"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRisk } from "@/components/app/hooks";
import { MiniVessel, PageTitle, Skeleton, TierPill } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { pct, usd } from "@/lib/format";
import Ticker from "@/components/app/Ticker";

export default function Markets() {
  const { data, isLoading, isError } = useRisk();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>("HYPE");
  const rows = useMemo(() => (data?.assets ?? []).filter((r) => r.coin.toLowerCase().includes(q.toLowerCase())), [data, q]);
  return (
    <div>
      <PageTitle title={<>Markets</>} sub="Every market measured by live HyperCore order-book depth. Fuller vessel, deeper market." />
      <a href="/app/curate" className="btn btn-ghost" style={{ minHeight: 40, fontSize: 14, alignSelf: "flex-start", marginBottom: 12 }}>Curator tools: create a Morpho market or your own vault →</a>
      <label htmlFor="q" style={{ position: "absolute", left: -9999 }}>Search market</label>
      <div className="glass" style={{ display: "flex", alignItems: "center", gap: 10, borderRadius: 16, padding: "0 14px", minHeight: 50, marginBottom: 14 }}>
        <Icon name="search" size={20} color="var(--muted)" />
        <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search market" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 15, minHeight: 48, outline: "none", color: "var(--ink)" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)", padding: "0 4px 10px" }}>
        <span>Market · tap for depth</span><span>Tier · safe LTV</span>
      </div>
      {isError && <div className="card">Live market data is unavailable right now. Try again in a moment.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))", gap: 12 }}>
        {isLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} h={80} />)}
        {rows.map((r) => {
          const isOpen = open === r.coin;
          const color = r.tier === "Thin" ? "#F2B544" : r.tier === "Too thin" ? "#E0704F" : "#22B39A";
          return (
            <div key={r.coin} className="card lift" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
              <button onClick={() => setOpen(isOpen ? null : r.coin)} aria-expanded={isOpen}
                style={{ textAlign: "left", border: 0, background: "transparent", padding: 0, display: "flex", alignItems: "center", gap: 12, minHeight: 52, color: "var(--ink)", cursor: "pointer" }}>
                <MiniVessel id={`mv-${r.coin}`} level={r.safeLtv / 0.7} color={color} />
                <div style={{ flexGrow: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 17, fontWeight: 600 }}>{r.coin === "HYPE" && <Logo name="HYPE" size={20} />}{r.coin}</div>
                  <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}><Ticker value={r.mid} format={(n) => usd(n)} /> · <span style={{ color: r.change24h >= 0 ? "var(--aqua-deep)" : "var(--err-fg)" }}>{r.change24h >= 0 ? "+" : ""}{pct(r.change24h)}</span></div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                  <TierPill tier={r.tier} />
                  <span className="num" style={{ fontSize: 14, fontWeight: 600 }}>{r.safeLtv ? <Ticker value={r.safeLtv} format={(n) => pct(n, 1)} /> : "Not borrowable"}</span>
                </div>
              </button>
              {isOpen && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                  <div className="label">Bid depth · HyperCore</div>
                  {r.depth.map((d, i) => {
                    const max = r.depth[r.depth.length - 1].bidUsd || 1;
                    return (
                      <div key={d.band} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span className="num" style={{ width: 48, fontSize: 12, color: "var(--muted)" }}>−{d.band * 100}%</span>
                        <div className="bar-track" style={{ flexGrow: 1, height: 10 }}><div className="bar-fill" style={{ width: `${(d.bidUsd / max) * 100}%`, animationDelay: `-${i * 0.5}s` }} /></div>
                        <span className="num" style={{ width: 70, textAlign: "right", fontSize: 12, fontWeight: 600 }}>{usd(d.bidUsd, true)}</span>
                      </div>
                    );
                  })}
                  <Link href={`/app/markets/${r.coin}`} className="btn btn-dark" style={{ minHeight: 46, marginTop: 4, fontSize: 15 }}>Open market <Icon name="arrow" size={16} /></Link>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="card" style={{ marginTop: 18, background: "#14213D", color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div><div style={{ fontSize: 16, fontWeight: 600 }}>Risk API for builders</div><div style={{ fontSize: 13, color: "#A9B4CC" }}>The same safe-LTV data, as open JSON.</div></div>
        <a href="/docs/api" className="btn btn-light" style={{ minHeight: 44, fontSize: 14 }}>Risk API docs</a>
      </div>
    </div>
  );
}
