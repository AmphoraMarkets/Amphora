import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import StatusSubscribe from "@/components/app/StatusSubscribe";
import { Logo } from "@/components/Logo";
import { cascade, type Cascade } from "@/lib/cascade";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Liquidation map",
  description: "How much collateral HyperEVM lenders (Morpho, Felix, HyperLend, HypurrFi) would sell if HYPE, BTC or ETH fell 5% to 50%, next to what the Hyperliquid order book can absorb.",
  alternates: { canonical: "/liquidation-map" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`);
const COLORS: Record<string, string> = { Morpho: "#2470FF", Felix: "#1FA37A", HyperLend: "#8A5CF6", HypurrFi: "#E8A33D" };

export default async function MapPage() {
  let c: Cascade | null = null;
  try { c = await cascade(); } catch { /* below */ }
  return (
    <main style={{ maxWidth: 940, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 16 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="lm" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Liquidation map · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Where the selling starts.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          If a coin falls, loans backed by it get liquidated and their collateral is sold, which can push the price lower and trigger more.
          Each bar is the collateral lenders would sell by the time the coin is down that much. The dashed line is the Hyperliquid bid depth within 5%: bars above it are more selling than the book holds.
        </p>
      </div>
      <StatusSubscribe kind="system" />
      {!c ? <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div> : c.coins.map((k) => {
        const max = Math.max(k.bidDepth5, ...k.steps.map((s) => s.soldUsd), 1);
        const W = 640, H = 180, bw = W / k.steps.length;
        const y = (v: number) => H - (v / max) * (H - 10);
        return (
          <div key={k.coin} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 18, fontWeight: 600 }}><Logo name={k.coin} size={24} />{k.coin} <span className="num" style={{ fontSize: 13, color: "var(--muted)", fontWeight: 400 }}>${k.mid.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span></div>
              <span className={`pill ${k.firstOverDepth != null && k.firstOverDepth <= 0.15 ? "pill-thin" : "pill-deep"}`}>
                {k.firstOverDepth == null ? "Book absorbs every step" : `Selling exceeds the book at −${Math.round(k.firstOverDepth * 100)}%`}
              </span>
            </div>
            <svg viewBox={`0 0 ${W} ${H + 22}`} width="100%" role="img" aria-label={`${k.coin} liquidations by price drop`}>
              {k.steps.map((s, i) => {
                let acc = 0;
                return (
                  <g key={s.drop}>
                    {Object.entries(s.byProtocol).map(([p, v]) => { const y0 = y(acc), y1 = y(acc + v); acc += v; return <rect key={p} x={i * bw + 8} width={bw - 16} y={y1} height={Math.max(0, y0 - y1)} fill={COLORS[p] ?? "#999"} />; })}
                    <text x={i * bw + bw / 2} y={H + 16} textAnchor="middle" fontSize="12" fill="var(--muted)">−{Math.round(s.drop * 100)}%</text>
                  </g>
                );
              })}
              {k.bidDepth5 > 0 && <line x1="0" x2={W} y1={y(k.bidDepth5)} y2={y(k.bidDepth5)} stroke="var(--ink)" strokeDasharray="5 5" strokeWidth="1.5" />}
            </svg>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "var(--muted)" }}>
              {Object.entries(COLORS).map(([p, col]) => <span key={p} style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: col }} />{p}</span>)}
              <span>· Bid depth within 5%: {usd(k.bidDepth5)}</span>
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Drop", "Price", "Sold", "Loans"].map((h) => <th key={h} style={{ padding: "4px 6px" }}>{h}</th>)}</tr></thead>
              <tbody>{k.steps.map((s) => <tr key={s.drop} style={{ borderTop: "1px solid var(--line)" }}><td className="num" style={{ padding: 6 }}>−{Math.round(s.drop * 100)}%</td><td className="num" style={{ padding: 6 }}>${s.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td><td className="num" style={{ padding: 6, fontWeight: 600, color: k.bidDepth5 && s.soldUsd > k.bidDepth5 ? "var(--err-fg)" : undefined }}>{usd(s.soldUsd)}</td><td className="num" style={{ padding: 6 }}>{s.positions}</td></tr>)}</tbody>
            </table>
          </div>
        );
      })}
      {c && c.aaveCoverage < 0.999 && <div className="card" style={{ fontSize: 13, background: "var(--warn-bg)", color: "var(--warn-fg)" }}>HyperLend and HypurrFi come from Amphora&apos;s borrower index, which is {(c.aaveCoverage * 100).toFixed(0)}% through older history, so their bars may be low. Morpho and Felix are complete.</div>}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
        Assumes the coin falls alone while debts stay put; correlated markets (kHYPE borrowed against HYPE) are left out. HyperLend and HypurrFi liquidate up to half the debt at first, Morpho and Felix the whole loan. Felix liquidations go to its Stability Pool first and may never reach the market. <Link href="/radar">Liquidation radar</Link> · <Link href="/bad-debt">Bad debt</Link> · Not advice.
      </p>
    </main>
  );
}
