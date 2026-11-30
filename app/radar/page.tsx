import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { radar } from "@/lib/radar";
import { usd } from "@/lib/format";

export const revalidate = 300;
// Data loaders fetch with cache: "no-store" (keepers need fresh reads); here the page-level revalidate decides instead,
// so the page is served from the CDN rather than rendered on every visit.
export const fetchCache = "force-cache";
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Liquidation radar",
  description: "Live list of sizeable HyperEVM loans close to liquidation on Morpho and Felix, and the latest liquidations. Updated every 5 minutes.",
  alternates: { canonical: "/radar" }
};

const short = (a: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

export default async function Radar() {
  const { atRisk, liquidations, coverage } = await radar();
  const totalAtRisk = atRisk.reduce((a, r) => a + r.debtUsd, 0);
  const card: React.CSSProperties = { padding: "16px 18px" };
  return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="rd" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Public · refreshed every 5 minutes</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(42px, 7vw, 68px)", lineHeight: 1.02 }}>Liquidation radar</h1>
        <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6, color: "var(--ink-2)", maxWidth: 640 }}>Loans of $5,000 or more with a health factor of 1.20 or less on HyperLend, HypurrFi, Morpho and Felix, riskiest first, and the latest liquidations on HyperEVM.</p>
        {coverage.indexed && coverage.backfill < 1 && <p className="num" style={{ margin: "8px 0 0", fontSize: 13, color: "var(--muted)" }}>Borrower index {Math.round(coverage.backfill * 100)}% back-filled; older HyperLend and HypurrFi borrowers appear as it completes.</p>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        {[["Loans at risk", atRisk.length.toLocaleString("en-US")], ["Debt at risk", usd(totalAtRisk, true)], ["Below 1.05", atRisk.filter((r) => r.healthFactor < 1.05).length.toLocaleString("en-US")], ["Liquidations listed", liquidations.length.toLocaleString("en-US")]].map(([l, v]) => (
          <div key={l} className="card" style={card}><div style={{ fontSize: 13, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 28, fontWeight: 600 }}>{v}</div></div>
        ))}
      </div>
      <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Closest to liquidation</div>
        {atRisk.length === 0 && <div style={{ fontSize: 14, color: "var(--muted)" }}>No large loans under 1.20 health right now.</div>}
        {atRisk.slice(0, 40).map((r, i) => {
          const tone = r.healthFactor < 1.05 ? ["var(--err-bg)", "var(--err-fg)"] : ["var(--warn-bg)", "var(--warn-fg)"];
          return (
            <a key={i} href={r.link} target="_blank" rel="noopener noreferrer" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 4, padding: "10px 12px", borderRadius: 14, background: "var(--surface-2)", textDecoration: "none", color: "var(--ink)" }}>
              <span style={{ fontWeight: 600 }}>{r.protocol} · {r.market}</span>
              <span className="pill num" style={{ background: tone[0], color: tone[1], justifySelf: "end" }}>{r.healthFactor.toFixed(3)}</span>
              <span className="num" style={{ fontSize: 12, color: "var(--muted)" }}>Debt {usd(r.debtUsd, true)} · collateral {usd(r.collateralUsd, true)} · {short(r.owner)}</span>
              <span className="num" style={{ fontSize: 12, color: "var(--muted)", justifySelf: "end" }}>−{(r.dropToLiq * 100).toFixed(1)}% to liq.</span>
            </a>
          );
        })}
      </div>
      <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Latest liquidations</div>
        {liquidations.length === 0 && <div style={{ fontSize: 14, color: "var(--muted)" }}>None reported recently.</div>}
        {liquidations.map((l) => (
          <a key={l.tx} href={`https://hyperevmscan.io/tx/${l.tx}`} target="_blank" rel="noopener noreferrer" className="num" style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, padding: "6px 0", textDecoration: "none", color: "var(--ink)", borderBottom: "1px solid var(--line-2)" }}>
            <span>{l.protocol} · {l.market} · {short(l.borrower)}</span><span>{usd(l.repaidUsd, true)} repaid · {ago(l.time)}</span>
          </a>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", lineHeight: 1.6 }}>Data: Amphora&apos;s own on-chain borrower index (HyperLend, HypurrFi, Morpho) and Felix contracts, health read live from each protocol. Watch your own loans with <Link href="/app/watch">Watch</Link> and set liquidation alerts on the <Link href="/app">Dashboard</Link>. Also as JSON: <span className="num">/api/v1/radar</span>.</p>
    </div>
  );
}
