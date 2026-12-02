"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRisk } from "./hooks";
import { LoadError } from "./ui";
import { pct, usd } from "@/lib/format";

type Row = { name: string; apy: number; usdStable?: boolean; note: string; risk: "Low" | "Medium" | "High" };
const j = (u: string) => fetch(u).then((r) => r.json()).catch(() => null);

/**
 * "What would X HYPE do over N months?" across the strategies Amphora can run: hold, stake, lend, Pendle fixed,
 * a kHYPE loop on Morpho, and delta-neutral funding. Rates are today's; the result is an estimate, not a promise.
 */
export default function StrategyCalculator() {
  const [amount, setAmount] = useState("100");
  const [months, setMonths] = useState(12);
  const [move, setMove] = useState(0);
  const risk = useRisk();
  const q = useQuery({
    queryKey: ["strategy-inputs"],
    queryFn: async () => {
      const [k, lend, pendle, morpho, funding] = await Promise.all([j("/api/kinetiq"), j("/api/lend?asset=HYPE"), j("/api/pendle"), j("/api/morpho"), j("/api/funding?coin=HYPE")]);
      return { k, lend, pendle, morpho, funding };
    },
    staleTime: 120_000
  });
  const px = risk.data?.assets.find((a) => a.coin === "HYPE")?.mid ?? 0;
  const qty = Number(amount) || 0;

  const rows = useMemo<Row[]>(() => {
    const d = q.data;
    if (!d) return [];
    const stake = d.k?.apy ?? 0;
    const bestLend = (d.lend?.offers ?? []).filter((o: { open: boolean }) => o.open).sort((a: { apy: number }, b: { apy: number }) => b.apy - a.apy)[0];
    const pt = (d.pendle?.markets ?? []).find((m: { name: string }) => /^kHYPE$/i.test(m.name)) ?? d.pendle?.markets?.[0];
    const loopMk = (d.morpho?.markets ?? []).filter((m: { collateral: { symbol: string }; loan: { symbol: string }; liquidityUsd: number }) => m.collateral.symbol === "kHYPE" && m.loan.symbol === "WHYPE" && m.liquidityUsd > 100_000).sort((a: { borrowApy: number }, b: { borrowApy: number }) => a.borrowApy - b.borrowApy)[0];
    const L = 3;
    const loop = loopMk ? L * stake - (L - 1) * loopMk.borrowApy : null;
    const fund = (d.funding?.avg7Apr ?? 0) * 100 * 0.5;
    const out: Row[] = [
      { name: "Just hold HYPE", apy: 0, note: "No yield, no extra risk.", risk: "Low" },
      { name: "Stake to kHYPE (Kinetiq)", apy: stake, note: "Staking yield; unstaking takes 7 days.", risk: "Low" }
    ];
    if (bestLend) out.push({ name: `Lend HYPE · ${bestLend.name}`, apy: bestLend.apy, note: "Variable rate; withdrawals need pool liquidity.", risk: "Low" });
    if (pt) {
      const toMaturity = Math.max(0, (new Date(pt.expiry).getTime() - Date.now()) / (30.44 * 86400_000));
      out.push({ name: `Pendle PT-${pt.name} (fixed)`, apy: pt.fixedApy * Math.min(1, toMaturity / Math.max(1, months)), note: `Fixed ${pt.fixedApy.toFixed(2)}% until ${new Date(pt.expiry).toLocaleDateString(undefined, { month: "short", year: "numeric" })}${toMaturity < months ? "; nothing assumed after that" : ""}.`, risk: "Low" });
    }
    if (loop != null) out.push({ name: `kHYPE loop ${L}x on Morpho`, apy: loop, note: `Stake yield ×${L} minus WHYPE borrow at ${loopMk.borrowApy.toFixed(2)}%. Liquidation if kHYPE depegs ~${Math.round((1 - (1 - 1 / L) / loopMk.lltv) * 100)}% vs HYPE; rates can flip negative.`, risk: "High" });
    if (fund) out.push({ name: "Delta-neutral funding", apy: fund, usdStable: true, note: "Half spot, half perp margin: 7-day average funding on half the capital. Value stays in dollars; funding can turn negative.", risk: "Medium" });
    return out;
  }, [q.data, months]);

  const res = rows.map((r) => {
    const growth = (r.apy / 100) * (months / 12);
    const endUsd = r.usdStable ? qty * px * (1 + growth) : qty * (1 + growth) * px * (1 + move / 100);
    const endHype = r.usdStable ? endUsd / Math.max(1e-9, px * (1 + move / 100)) : qty * (1 + growth);
    return { ...r, endUsd, endHype };
  }).sort((a, b) => b.endUsd - a.endUsd);
  // Bars show the spread between strategies, not the whole amount, so small differences are visible.
  const max = Math.max(1, ...res.map((r) => r.endUsd)), min = Math.min(...res.map((r) => r.endUsd)) * 0.995;
  const tone = { Low: ["var(--ok-bg)", "var(--ok-fg)"], Medium: ["var(--warn-bg)", "var(--warn-fg)"], High: ["var(--err-bg)", "var(--err-fg)"] } as const;

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div className="label">Strategy calculator</div>
        <div className="serif" style={{ fontSize: 20, lineHeight: 1.25, marginTop: 4 }}>What could your HYPE do?</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>HYPE
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 12px", fontSize: 16, background: "var(--surface)", color: "var(--ink)" }} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}><span>Months <b className="num">{months}</b></span>
          <input type="range" min={1} max={24} value={months} onChange={(e) => setMonths(Number(e.target.value))} style={{ minHeight: 44, accentColor: "var(--navy)" }} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}><span>HYPE price by then <b className="num">{move > 0 ? "+" : ""}{move}%</b></span>
          <input type="range" min={-60} max={100} step={5} value={move} onChange={(e) => setMove(Number(e.target.value))} style={{ minHeight: 44, accentColor: "var(--navy)" }} />
        </label>
      </div>
      {risk.isError && !px ? <LoadError what="The HYPE price" onRetry={() => { risk.refetch(); q.refetch(); }} /> : q.isLoading || !px ? <div className="shim" style={{ height: 200, borderRadius: 16 }} /> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {res.map((r) => (
            <div key={r.name} style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <span style={{ fontWeight: 600, fontSize: 14 }}>{r.name}</span>
                <span className="num" style={{ fontWeight: 600 }}>{usd(r.endUsd, r.endUsd >= 100_000)}</span>
              </div>
              <div className="bar-track" style={{ height: 6 }}><div style={{ height: 6, borderRadius: 3, width: `${Math.max(4, ((r.endUsd - min) / Math.max(1e-9, max - min)) * 100)}%`, background: "var(--aqua-deep)" }} /></div>
              <div className="num" style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: "var(--muted)" }}>
                <span>{pct(r.apy / 100, 2)} a year · ≈ {r.endHype.toLocaleString(undefined, { maximumFractionDigits: 2 })} HYPE</span>
                <span className="pill" style={{ background: tone[r.risk][0], color: tone[r.risk][1] }}>{r.risk} risk</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.45 }}>{r.note}</div>
            </div>
          ))}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Today&apos;s rates held flat for the whole period, simple interest, no gas or swap costs. Rates move, and leveraged or perp strategies can lose money. Not financial advice.</p>
    </div>
  );
}
