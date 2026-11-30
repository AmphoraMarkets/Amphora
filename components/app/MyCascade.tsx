"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { LenderPosition } from "@/lib/aave";
import { priceOf } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import type { MorphoPosition } from "@/lib/morpho";
import type { Cascade } from "@/lib/cascade";
import { riskCoin } from "@/lib/vaultFlags";
import { usd } from "@/lib/format";

/**
 * "Your spot on the liquidation map": where each of the wallet's loans sits on the market-wide cascade for its
 * collateral coin. A loan that liquidates after lenders' combined selling already exceeds the Hyperliquid book is
 * exposed to gaps: the price can jump past its liquidation level. Suggests the repayment that moves it 10 points lower.
 */
type Loan = { key: string; label: string; coin: "HYPE" | "BTC" | "ETH"; drop: number; debtUsd: number };

function loans(positions: LenderPosition[] = [], morpho: MorphoPosition[] = [], felix: FelixTrove[] = [], mids: Record<string, number>): Loan[] {
  const out: Loan[] = [];
  const ok = (c: string | null): c is Loan["coin"] => c === "HYPE" || c === "BTC" || c === "ETH";
  for (const p of positions) {
    if (p.debtUsd < 50 || !p.healthFactor || p.healthFactor <= 1) continue;
    const top = p.supplied.filter((s) => s.collateral).map((s) => ({ s, usd: s.amount * priceOf(s.symbol, mids) })).sort((a, b) => b.usd - a.usd)[0];
    const coin = top ? riskCoin(top.s.symbol) : null;
    if (ok(coin)) out.push({ key: `aave:${p.id}`, label: `${p.name} loan`, coin, drop: 1 - 1 / p.healthFactor, debtUsd: p.debtUsd });
  }
  for (const m of morpho) {
    const coin = riskCoin(m.market.collateral.symbol);
    if (m.debtUsd < 50 || !m.liqPrice || !ok(coin) || riskCoin(m.market.loan.symbol) === coin) continue;
    out.push({ key: `morpho:${m.market.id}`, label: `Morpho ${m.market.collateral.symbol}/${m.market.loan.symbol}`, coin, drop: 1 - m.liqPrice / Math.max(1e-9, m.market.collateral.priceUsd), debtUsd: m.debtUsd });
  }
  for (const t of felix) {
    if (t.debt < 50 || t.healthFactor <= 1) continue;
    out.push({ key: `felix:${t.id}`, label: `Felix ${t.branch} trove`, coin: t.branch === "BTC" ? "BTC" : "HYPE", drop: 1 - 1 / t.healthFactor, debtUsd: t.debt });
  }
  return out.filter((l) => l.drop > 0 && l.drop < 0.9);
}

/** Collateral sold market-wide by the time the coin is down `d` (linear between the map's steps). */
function soldAt(c: Cascade["coins"][number], d: number) {
  const pts = [{ drop: 0, soldUsd: 0 }, ...c.steps];
  for (let i = 1; i < pts.length; i++) if (d <= pts[i].drop) { const a = pts[i - 1], b = pts[i]; return a.soldUsd + ((d - a.drop) / (b.drop - a.drop)) * (b.soldUsd - a.soldUsd); }
  return pts.at(-1)!.soldUsd;
}

export default function MyCascade({ positions, morpho, felix, mids }: { positions?: LenderPosition[]; morpho?: MorphoPosition[]; felix?: FelixTrove[]; mids: Record<string, number> }) {
  const ls = loans(positions, morpho, felix, mids);
  const q = useQuery({ queryKey: ["cascade"], enabled: ls.length > 0, staleTime: 600_000, queryFn: async () => (await (await fetch("/api/cascade")).json()) as Cascade });
  if (!ls.length || !q.data) return null;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}><div className="label">Your spot on the liquidation map</div><Link prefetch={false} href="/liquidation-map" style={{ fontSize: 13, color: "var(--aqua-deep)", fontWeight: 600 }}>Full map</Link></div>
      {ls.map((l) => {
        const c = q.data.coins.find((x) => x.coin === l.coin);
        if (!c) return null;
        const before = soldAt(c, l.drop);
        const depth = c.bidDepth5 || 1;
        const inside = before > depth;
        const near = !inside && before > depth * 0.5;
        const target = Math.min(0.85, l.drop + 0.1);
        const repay = l.debtUsd * (1 - (1 - target) / (1 - l.drop));
        const W = 300, H = 56, max = Math.max(depth, ...c.steps.map((s) => s.soldUsd)) * 1.05, x = (d: number) => (d / 0.5) * W;
        return (
          <div key={l.key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
              <b>{l.label}</b>
              <span className={`pill ${inside ? "pill-thin" : near ? "pill-mod" : "pill-deep"}`}>{inside ? "Inside the cascade" : near ? "Near the cascade" : "Ahead of the crowd"}</span>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={`${l.coin} selling by drop, your loan at minus ${Math.round(l.drop * 100)} percent`} style={{ background: "var(--surface-3)", borderRadius: 10 }}>
              <path d={`M0 ${H} ${[{ drop: 0, soldUsd: 0 }, ...c.steps].map((s) => `L${x(s.drop)} ${H - (s.soldUsd / max) * H}`).join(" ")} L${W} ${H} Z`} fill="#2470FF" fillOpacity="0.25" stroke="#2470FF" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              <line x1="0" x2={W} y1={H - (depth / max) * H} y2={H - (depth / max) * H} stroke="var(--ink)" strokeDasharray="4 4" strokeWidth="1" />
              <line x1={x(Math.min(0.5, l.drop))} x2={x(Math.min(0.5, l.drop))} y1="0" y2={H} stroke="#E0526B" strokeWidth="2.5" />
            </svg>
            <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>
              Liquidates if {l.coin} falls {Math.round(l.drop * 100)}%. By then lenders would already be selling about {usd(before, true)} of {l.coin} collateral against {usd(depth, true)} of bids within 5%.
              {inside ? " At that point the book is overrun, so the price can skip past your level and liquidation fills worse." : near ? " The book is getting thin by then." : " Most of that selling still fits in the book."}
              {" "}Repaying about <b>{usd(repay, true)}</b> moves your line to −{Math.round(target * 100)}%.
            </div>
          </div>
        );
      })}
    </div>
  );
}
