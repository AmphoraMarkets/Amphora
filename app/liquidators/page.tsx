import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { liquidatorStats, type LiqStats } from "@/lib/liquidators";
import { EXPLORER } from "@/lib/chains";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Liquidator analytics",
  description: "Who liquidates Morpho loans on HyperEVM, how much debt they repaid, the bonus they kept, the busiest markets and liquidations that left bad debt.",
  alternates: { canonical: "/liquidators" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const ago = (t: number) => { const h = (Date.now() - t) / 3600_000; return h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`; };

export default async function Liquidators({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const days = [7, 30, 90].includes(Number((await searchParams).days)) ? Number((await searchParams).days) : 30;
  let s: LiqStats | null = null;
  try { s = await liquidatorStats(days); } catch { /* below */ }
  const th: React.CSSProperties = { padding: "6px 8px", textAlign: "left", color: "var(--muted)", fontSize: 12 };
  const td: React.CSSProperties = { padding: "8px", borderTop: "1px solid var(--line)" };
  return (
    <main style={{ maxWidth: 940, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="lq" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Liquidator analytics · Morpho · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Who cleans up, and what they keep.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Every liquidation repays a borrower&apos;s debt and hands the liquidator collateral worth more than that. The difference is the bonus borrowers pay. Here is who collected it, where, and which liquidations still left bad debt.</p>
      </div>
      <div style={{ display: "flex", gap: 6 }}>{[7, 30, 90].map((d) => <Link key={d} href={`/liquidators?days=${d}`} className={d === days ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 36, padding: "0 14px", fontSize: 13 }}>{d} days</Link>)}</div>
      {!s ? <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            {[["Liquidations", String(s.total.count)], ["Debt repaid", usd(s.total.repaidUsd)], ["Bonus kept", usd(s.total.bonusUsd)], ["Bad debt left", usd(s.total.badDebtUsd)], ["Liquidators", String(s.total.liquidators)]].map(([k, v]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 20, fontWeight: 600 }}>{v}</div></div>)}
          </div>
          <div className="card" style={{ overflowX: "auto" }}>
            <div className="label">Liquidators</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 600 }}>
              <thead><tr>{["Liquidator", "Liquidations", "Debt repaid", "Share", "Bonus kept", "Markets", "Last"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{s.liquidators.slice(0, 20).map((l) => <tr key={l.address}><td className="num" style={td}><a href={`${EXPLORER}/address/${l.address}`} target="_blank" rel="noopener">{l.label ?? short(l.address)}</a></td><td className="num" style={td}>{l.count}</td><td className="num" style={{ ...td, fontWeight: 600 }}>{usd(l.repaidUsd)}</td><td className="num" style={td}>{(l.share * 100).toFixed(1)}%</td><td className="num" style={td}>{usd(l.bonusUsd)}</td><td className="num" style={td}>{l.markets}</td><td className="num" style={{ ...td, color: "var(--muted)" }}>{ago(l.last)}</td></tr>)}</tbody>
            </table>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div className="label">Busiest markets</div>
              {s.markets.map((m) => <Link key={m.marketId} href={`/morpho/${m.marketId}`} className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between", textDecoration: "none", color: "inherit" }}><span>{m.market}</span><span>{m.count} · {usd(m.repaidUsd)}{m.badDebtUsd >= 1 ? <b style={{ color: "var(--err-fg)" }}> · bad debt {usd(m.badDebtUsd)}</b> : ""}</span></Link>)}
            </div>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div className="label">Liquidations that left bad debt</div>
              {s.badDebt.length === 0 ? <span style={{ fontSize: 13, color: "var(--ink-2)" }}>None in this period: every liquidated loan was covered by its collateral.</span> :
                s.badDebt.map((t) => <a key={t.tx} href={`${EXPLORER}/tx/${t.tx}`} target="_blank" rel="noopener" className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}><span>{t.market}</span><span style={{ color: "var(--err-fg)" }}>{usd(t.badDebtUsd)} · {ago(t.time)}</span></a>)}
            </div>
          </div>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="label">Latest</div>
            {s.recent.map((t) => <a key={t.tx} href={`${EXPLORER}/tx/${t.tx}`} target="_blank" rel="noopener" className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between", gap: 8 }}><span>{t.market} · {short(t.borrower)}</span><span>{usd(t.repaidUsd)} repaid · bonus {usd(t.bonusUsd)} · {ago(t.time)}</span></a>)}
          </div>
        </>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Morpho only, from Morpho&apos;s data; bonus is collateral seized minus debt repaid at today&apos;s prices, before the liquidator&apos;s swap costs and gas. <Link href="/radar">Liquidation radar</Link> · <Link href="/liquidation-map">Liquidation map</Link></p>
    </main>
  );
}
