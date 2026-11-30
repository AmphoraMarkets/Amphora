"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Backtest } from "@/lib/backtest";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet } from "./Sheet";

/** "If I had opened this loan N days ago": the real price path replayed on every lender, lowest health and cost. */
export default function LoanBacktest({ collateral, borrow, amount, ltv, onClose }: { collateral: string; borrow: string; amount: number; ltv: number; onClose: () => void }) {
  const [days, setDays] = useState(90);
  const q = useQuery({
    queryKey: ["backtest", collateral, borrow, amount, ltv, days],
    staleTime: 600_000,
    queryFn: async () => { const r = await fetch(`/api/backtest?collateral=${collateral}&borrow=${borrow}&amount=${amount}&ltv=${ltv}&days=${days}`); const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Backtest failed"); return j as Backtest; }
  });
  const d = q.data;
  const W = 320, H = 70;
  const path = d && (() => {
    const xs = d.prices.map((p) => p[0]), ys = d.prices.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return d.prices.map(([t, p], i) => `${i ? "L" : "M"}${(((t - x0) / (x1 - x0 || 1)) * W).toFixed(1)},${(H - ((p - y0) / (y1 - y0 || 1)) * H).toFixed(1)}`).join(" ");
  })();
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <Sheet title="Backtest this loan" onClose={onClose}>
      <div style={{ display: "flex", gap: 6 }}>
        {[30, 60, 90].map((n) => <button key={n} onClick={() => setDays(n)} aria-pressed={days === n} className={days === n ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 38, flex: 1, fontSize: 13 }}>{n} days ago</button>)}
      </div>
      <div style={{ fontSize: 14, color: "var(--ink-2)" }}>{amount.toLocaleString()} {collateral} as collateral, borrowing {pct(ltv, 0)} of its value in {borrow}, opened {days} days ago and held until now.</div>
      {q.isLoading && <div className="shim" style={{ height: 160, borderRadius: 14 }} />}
      {q.error && <Notice tone="error">{String((q.error as Error).message)}</Notice>}
      {d && (
        <>
          <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}>
            <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}><span>{collateral} {usd(d.startPrice)} → {usd(d.endPrice)}</span><span>low {usd(d.minPrice)} · max drop {pct(d.maxDrawdown, 0)}</span></div>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-label="Price path"><path d={path!} fill="none" stroke="var(--aqua)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" /></svg>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {d.legs.map((l) => (
              <div key={l.id} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "9px 12px", display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, fontSize: 14 }}><span>{l.name}</span><span style={{ color: l.liquidatedAt ? "var(--err-fg)" : l.minHealth < 1.15 ? "var(--warn-fg)" : "var(--ok-fg)" }}>{l.liquidatedAt ? `Liquidated ${day(l.liquidatedAt)}` : `Survived · low ${l.minHealth.toFixed(2)}`}</span></div>
                <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>liquidation at {pct(l.liqLtv, 0)} LTV · lowest health {l.minHealth.toFixed(2)} on {day(l.minAt)} · interest {usd(l.interestUsd)} at {l.rateSource === "history" ? "recorded rates" : `today's ${pct(l.apyNow / 100, 2)}`}</div>
              </div>
            ))}
          </div>
          <Notice tone="warn">Uses each period&apos;s lowest price, so it is on the cautious side. Rates come from Amphora&apos;s own records where they exist and today&apos;s rate before that. kHYPE follows HYPE&apos;s price. The past is not a forecast.</Notice>
        </>
      )}
    </Sheet>
  );
}
