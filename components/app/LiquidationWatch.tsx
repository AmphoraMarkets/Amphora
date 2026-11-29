"use client";
import { useEffect, useRef, useState } from "react";
import type { ClearinghouseState } from "@/lib/hl";
import type { RiskRow } from "@/lib/risk";
import { pct, usd } from "@/lib/format";
import { Icon } from "../Icon";

type Level = "Safe" | "Careful" | "At risk";
const tone: Record<Level, { bg: string; fg: string; bar: string }> = {
  Safe: { bg: "var(--ok-bg)", fg: "var(--ok-fg)", bar: "#22B39A" },
  Careful: { bg: "var(--warn-bg)", fg: "var(--warn-fg)", bar: "#F2B544" },
  "At risk": { bg: "var(--err-bg)", fg: "var(--err-fg)", bar: "#E0704F" }
};

/**
 * Watches open Hyperliquid positions: distance to liquidation price, and whether the position is
 * larger than what the order book can absorb within 2% (a forced exit would move the market).
 */
export default function LiquidationWatch({ state, risk }: { state?: ClearinghouseState; risk?: RiskRow[] }) {
  const [notify, setNotify] = useState(false);
  const alerted = useRef<Set<string>>(new Set());
  const rows = (state?.assetPositions ?? []).map(({ position: p }) => {
    const r = risk?.find((x) => x.coin === p.coin);
    const mark = r?.mid ?? Number(p.entryPx);
    const liq = p.liquidationPx ? Number(p.liquidationPx) : null;
    const dist = liq && mark ? Math.abs(mark - liq) / mark : null;
    const size = Math.abs(Number(p.positionValue));
    const long = Number(p.szi) > 0;
    const d2 = r?.depth.find((d) => d.band === 0.02);
    const absorb = d2 ? (long ? d2.bidUsd : d2.askUsd) : null;
    const tooBig = absorb != null && size > absorb * 0.5;
    const level: Level = dist == null ? (tooBig ? "Careful" : "Safe") : dist < 0.1 ? "At risk" : dist < 0.2 || tooBig ? "Careful" : "Safe";
    return { coin: p.coin, long, mark, liq, dist, size, absorb, tooBig, level };
  });

  useEffect(() => {
    if (!notify || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const r of rows) {
      if (r.level === "At risk" && !alerted.current.has(r.coin)) {
        alerted.current.add(r.coin);
        new Notification(`Amphora: ${r.coin} ${r.long ? "long" : "short"} near liquidation`, { body: `Liquidation at ${r.liq ? usd(r.liq) : "—"}, ${r.dist != null ? pct(r.dist) : "—"} away.`, icon: "/icon.svg" });
      }
      if (r.level !== "At risk") alerted.current.delete(r.coin);
    }
  }, [rows, notify]);

  if (rows.length === 0) return null;
  const worst = rows.some((r) => r.level === "At risk") ? "At risk" : rows.some((r) => r.level === "Careful") ? "Careful" : "Safe";
  const canNotify = typeof window !== "undefined" && "Notification" in window;

  return (
    <div className="card rise" style={{ display: "flex", flexDirection: "column", gap: 12, boxShadow: `inset 0 0 0 2px ${tone[worst].bar}, 0 10px 30px rgba(20,33,61,0.07)` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 34, height: 34, borderRadius: 10, background: tone[worst].bg, color: tone[worst].fg, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="warn" size={18} /></span>
          <div><div style={{ fontSize: 16, fontWeight: 600 }}>Liquidation watch</div><div style={{ fontSize: 12, color: "var(--muted)" }}>Distance to liquidation and exit depth, live</div></div>
        </div>
        {canNotify && (
          <button
            onClick={async () => { const p = await Notification.requestPermission(); setNotify(p === "granted"); }}
            className={notify ? "btn btn-ghost" : "btn btn-dark"} style={{ minHeight: 44, padding: "0 16px", fontSize: 14 }}>
            {notify ? "Alerts on" : "Alert me"}
          </button>
        )}
      </div>
      {rows.map((r) => (
        <div key={r.coin} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{r.coin} {r.long ? "long" : "short"}</span>
            <span className="pill" style={{ background: tone[r.level].bg, color: tone[r.level].fg }}>{r.level}</span>
          </div>
          <div className="bar-track" style={{ height: 8 }} aria-hidden><div style={{ height: 8, borderRadius: 4, width: `${Math.min(100, ((r.dist ?? 0.5) / 0.5) * 100)}%`, background: tone[r.level].bar, transition: "width .6s" }} /></div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--ink-2)", flexWrap: "wrap", gap: 6 }}>
            <span>Mark {usd(r.mark)} · liq {r.liq ? usd(r.liq) : "none"}</span>
            <span>{r.dist != null ? `${pct(r.dist)} away` : "no liquidation price"}</span>
          </div>
          {r.tooBig && <div style={{ fontSize: 12, color: "var(--warn-fg)" }}>Position ({usd(r.size, true)}) is large next to {usd(r.absorb ?? 0, true)} of depth within 2%. A forced exit could move the price.</div>}
        </div>
      ))}
    </div>
  );
}
