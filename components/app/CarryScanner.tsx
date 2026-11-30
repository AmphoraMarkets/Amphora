"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { LoadError } from "./ui";
import { useRates, useRisk } from "./hooks";
import { Logo } from "../Logo";
import type { LendOffer } from "@/lib/lend";
import type { Quote } from "@/lib/rates";

const COLL = ["HYPE", "kHYPE", "BTC", "ETH"] as const;
const STABLES = ["USDC", "USDT0"] as const;
const RISK_COIN: Record<string, { coin: string; haircut: number }> = { HYPE: { coin: "HYPE", haircut: 1 }, kHYPE: { coin: "HYPE", haircut: 0.9 }, BTC: { coin: "BTC", haircut: 1 }, ETH: { coin: "ETH", haircut: 1 } };
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

type Pair = { stable: string; q: Quote & { direct?: boolean }; o: LendOffer; spread: number };

/**
 * Carry scanner: borrow a stablecoin against collateral on one lender, lend it on another, keep the spread.
 * Only open markets that Amphora can execute from the wallet are paired; the same pool on both sides is skipped.
 */
export default function CarryScanner() {
  const [coll, setColl] = useState<(typeof COLL)[number]>("HYPE");
  const [size, setSize] = useState("10000");
  const r1 = useRates(coll, "USDC"), r2 = useRates(coll, "USDT0");
  const risk = useRisk();
  const lend = useQuery({
    queryKey: ["carry-lend"],
    staleTime: 120_000,
    queryFn: async () => Object.fromEntries(await Promise.all(STABLES.map(async (s) => [s, ((await (await fetch(`/api/lend?asset=${s}`)).json()) as { offers?: LendOffer[] }).offers ?? []] as const))) as Record<string, LendOffer[]>
  });
  const borrowUsd = Number(size.replace(/,/g, "")) || 0;

  const pairs = useMemo(() => {
    const out: Pair[] = [];
    for (const [stable, r] of [["USDC", r1.data], ["USDT0", r2.data]] as const) {
      for (const q of (r?.quotes ?? []) as (Quote & { direct?: boolean })[]) {
        if (!q.open || !q.direct || q.liquidityUsd < Math.max(50_000, borrowUsd * 2)) continue;
        for (const o of lend.data?.[stable] ?? []) {
          if (!o.open || o.lenderId === q.lender.id) continue;
          if (o.roomUsd != null && o.roomUsd < borrowUsd) continue;
          out.push({ stable, q, o, spread: o.apy - q.borrowApy });
        }
      }
    }
    return out.sort((a, b) => b.spread - a.spread);
  }, [r1.data, r2.data, lend.data, borrowUsd]);

  const row = risk.data?.assets.find((a) => a.coin === RISK_COIN[coll].coin);
  const safe = (row?.safeLtv ?? 0) * RISK_COIN[coll].haircut;
  const liq = (row?.liqThreshold ?? 0) * RISK_COIN[coll].haircut;
  // Suggest borrowing at half of the safe LTV: collateral needed for the chosen borrow, and the drop that liquidates it.
  const ltv = safe * 0.5;
  const collUsd = ltv > 0 ? borrowUsd / ltv : 0;
  const drop = liq > 0 && ltv > 0 ? 1 - ltv / liq : 0;
  const loading = r1.isLoading || r2.isLoading || lend.isLoading;
  const good = pairs.filter((p) => p.spread > 0.05).slice(0, 5);

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div className="label">Carry scanner</div>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>borrow on one lender, lend on another</span>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {COLL.map((c) => <button key={c} onClick={() => setColl(c)} aria-pressed={coll === c} style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: coll === c ? "var(--navy)" : "var(--surface)", color: coll === c ? "var(--on-navy)" : "var(--ink)", boxShadow: coll === c ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{c}</button>)}
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, marginLeft: "auto" }}>Borrow $
          <input inputMode="numeric" aria-label="Borrow size in USD" value={size} onChange={(e) => setSize(e.target.value.replace(/[^0-9]/g, ""))} className="num" style={{ width: 100, minHeight: 40, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 10px", background: "var(--surface)", color: "var(--ink)", fontSize: 15 }} />
        </label>
      </div>
      {loading && <div className="shim" style={{ height: 120, borderRadius: 14 }} />}
      {!loading && !pairs.length && (r1.isError || lend.isError) && <LoadError what="Lender rates" onRetry={() => { r1.refetch(); r2.refetch(); lend.refetch(); }} />}
      {!loading && good.length === 0 && !(!pairs.length && (r1.isError || lend.isError)) && (
        <p style={{ margin: 0, fontSize: 14, color: "var(--ink-2)" }}>No positive carry against {coll} right now{pairs[0] ? `: the best pair would lose ${Math.abs(pairs[0].spread).toFixed(2)}% a year (${pairs[0].q.lender.name} → ${pairs[0].o.name}).` : "."} Rates move every block; check back or set a rate alert.</p>
      )}
      {good.map((p) => (
        <div key={`${p.stable}-${p.q.lender.id}-${p.o.lenderId}-${p.o.vault ?? ""}`} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 14 }}>
            <Logo name={p.q.lender.name} size={24} /><span>Borrow {p.stable} on <b>{p.q.lender.name}</b> <span className="num">{p.q.borrowApy.toFixed(2)}%</span></span>
            <span aria-hidden style={{ color: "var(--muted)" }}>→</span>
            <Logo name={p.o.logo ?? p.o.name} size={24} /><span>lend on <b>{p.o.name}</b> <span className="num">{p.o.apy.toFixed(2)}%</span></span>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="num" style={{ fontSize: 18, fontWeight: 700, color: "var(--aqua-deep)" }}>+{p.spread.toFixed(2)}%</div>
            <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>≈ {usd((borrowUsd * p.spread) / 100)}/yr</div>
          </div>
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link prefetch={false} href={`/app/borrow?collateral=${coll}&borrow=${p.stable}`} className="btn btn-dark" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>1 · Borrow {p.stable}</Link>
            <Link prefetch={false} href={`/app/earn?tab=pools&asset=${p.stable}`} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>2 · Lend on {p.o.name}</Link>
          </div>
        </div>
      ))}
      {good.length > 0 && safe > 0 && (
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--muted)" }}>
          At half of {coll}&apos;s safe LTV ({Math.round(ltv * 100)}%), {usd(borrowUsd)} needs about {usd(collUsd)} of {coll} and liquidates after a {Math.round(drop * 100)}% fall. Both rates are variable and can flip the spread; your collateral is still exposed to {coll}&apos;s price.
        </p>
      )}
    </div>
  );
}
