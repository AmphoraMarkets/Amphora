import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { badDebt, badDebtHistory, type BadDebt } from "@/lib/badDebt";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Bad debt tracker",
  description: "Loans on HyperLend, HypurrFi and Morpho (HyperEVM) whose collateral is worth less than the debt, by lender and market, with the daily trend.",
  alternates: { canonical: "/bad-debt" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`);

export default async function BadDebtPage() {
  let b: BadDebt | null = null;
  try { b = await badDebt(); } catch { /* shown below */ }
  const hist = await badDebtHistory().catch(() => []);
  const total = b ? b.byProtocol.reduce((a, p) => a + p.shortfallUsd, 0) : 0;
  const pts = hist.slice(-90);
  const hi = Math.max(1, ...pts.map((p) => p.total));
  const W = 300, H = 70;
  const path = pts.map((p, i) => `${i ? "L" : "M"}${((i / Math.max(1, pts.length - 1)) * W).toFixed(1)} ${(H - (p.total / hi) * (H - 6)).toFixed(1)}`).join(" ");
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 16 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="bd" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Bad debt tracker · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Debt no collateral can repay.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          When a loan&apos;s collateral is worth less than its debt, liquidation cannot make lenders whole; the gap is bad debt, usually carried by the lender&apos;s reserves or its suppliers.
          Amphora checks every borrower in its own index, valued with each lender&apos;s oracle.
        </p>
      </div>
      {!b ? <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            <div className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>Total bad debt</div><div className="num" style={{ fontSize: 24, fontWeight: 600, color: total > 10_000 ? "var(--err-fg)" : undefined }}>{usd(total)}</div></div>
            {b.byProtocol.map((p) => <div key={p.protocolId} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)", display: "flex", gap: 6, alignItems: "center" }}><Logo name={p.protocol} size={16} />{p.protocol}</div><div className="num" style={{ fontSize: 20, fontWeight: 600 }}>{usd(p.shortfallUsd)}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>{p.positions} positions</div></div>)}
          </div>
          {b.coverage < 0.999 && <div className="card" style={{ fontSize: 13, background: "var(--warn-bg)", color: "var(--warn-fg)" }}>The borrower index still fills in older history ({(b.coverage * 100).toFixed(b.coverage < 0.1 ? 1 : 0)}% done), so positions opened long ago and untouched since may be missing. Totals can only rise as it completes.</div>}
          {pts.length > 1 && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="label">Daily total · last {pts.length} days</div>
              <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Bad debt total by day" style={{ background: "var(--surface-3)", borderRadius: 12 }}><path d={path} fill="none" stroke="#E0526B" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
            </div>
          )}
          {b.byMarket.length > 0 && (
            <div className="card" style={{ overflowX: "auto" }}>
              <div className="label">By market</div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, marginTop: 8 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Lender", "Market", "Bad debt", "Positions"].map((h) => <th key={h} style={{ padding: "6px 8px" }}>{h}</th>)}</tr></thead>
                <tbody>{b.byMarket.slice(0, 20).map((m) => <tr key={`${m.protocol}${m.marketId ?? m.market}`} style={{ borderTop: "1px solid var(--line)" }}><td style={{ padding: 8 }}>{m.protocol}</td><td style={{ padding: 8 }}>{m.marketId ? <a href={`https://app.morpho.org/hyperevm/market/${m.marketId}`} target="_blank" rel="noopener">{m.market}</a> : m.market}</td><td className="num" style={{ padding: 8, fontWeight: 600 }}>{usd(m.shortfallUsd)}</td><td className="num" style={{ padding: 8 }}>{m.positions}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {b.top.length === 0 && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>No underwater loans found in the index right now.</div>}
          {b.top.length > 0 && (
            <div className="card" style={{ overflowX: "auto" }}>
              <div className="label">Largest underwater loans</div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, marginTop: 8, minWidth: 520 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Lender", "Market", "Debt", "Collateral", "Shortfall", "Borrower"].map((h) => <th key={h} style={{ padding: "6px 8px" }}>{h}</th>)}</tr></thead>
                <tbody>{b.top.map((u) => <tr key={`${u.protocolId}${u.marketId ?? ""}${u.owner}`} style={{ borderTop: "1px solid var(--line)" }}><td style={{ padding: 8 }}>{u.protocol}</td><td style={{ padding: 8 }}>{u.market}</td><td className="num" style={{ padding: 8 }}>{usd(u.debtUsd)}</td><td className="num" style={{ padding: 8 }}>{usd(u.collateralUsd)}</td><td className="num" style={{ padding: 8, fontWeight: 600, color: "var(--err-fg)" }}>{usd(u.shortfallUsd)}</td><td className="num" style={{ padding: 8 }}>{u.owner.slice(0, 6)}…{u.owner.slice(-4)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Loans below $1 of shortfall are ignored. Felix troves are left out: Liquity-style redistribution spreads them across other troves instead. Machine-readable: <a href="/api/v1/bad-debt">/api/v1/bad-debt</a> · <Link href="/radar">Liquidation radar</Link> · <Link href="/oracles">Oracle monitor</Link></p>
    </main>
  );
}
