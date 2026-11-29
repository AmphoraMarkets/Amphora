import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { marketFlags, marketXray } from "@/lib/morphoXray";
import { loadRisk } from "@/lib/riskdata";
import { morphoMarkets } from "@/lib/morphoApi";
import { EXPLORER } from "@/lib/chains";

export const revalidate = 300;
export const maxDuration = 60;

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);
const pc = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = (await params).id;
  const m = (await morphoMarkets().catch(() => [])).find((x) => x.id.toLowerCase() === id.toLowerCase());
  return m ? { title: `${m.collateral.symbol}/${m.loan.symbol} Morpho market X-ray`, description: `The ${m.collateral.symbol}/${m.loan.symbol} Morpho market on HyperEVM: usage, rates, vaults lending into it, borrowers and how close they are to liquidation.`, alternates: { canonical: `/morpho/${m.id}` } } : { title: "Market not found" };
}

export default async function MarketPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) notFound();
  const [x, risk] = await Promise.all([marketXray(id).catch(() => null), loadRisk(14).catch(() => [])]);
  if (!x) notFound();
  const m = x.market;
  const flags = marketFlags(x, risk);
  const card: React.CSSProperties = { padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10, overflowX: "auto" };
  const stats: [string, string][] = [["Supplied", usd(x.supplyUsd)], ["Borrowed", usd(x.borrowUsd)], ["Utilization", pc(x.utilization)], ["Borrow APY", `${x.rateNow.toFixed(2)}%`], ["Liquidation LTV", pc(m.lltv, 1)], ["Borrowers", x.borrowers < 0 ? "—" : String(x.borrowers)]];
  return (
    <main style={{ maxWidth: 940, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="mx" /><Wordmark size={22} /></Link>
      <div>
        <div className="label"><Link href="/morpho">Morpho market X-ray</Link> · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(36px, 6vw, 56px)", lineHeight: 1.04, display: "flex", alignItems: "center", gap: 12 }}><Logo name="Morpho" size={44} />{m.collateral.symbol} / {m.loan.symbol}</h1>
        <p className="num" style={{ margin: "8px 0 0", fontSize: 13, color: "var(--muted)", overflowWrap: "anywhere" }}>
          Oracle <a href={`${EXPLORER}/address/${m.params.oracle}`} target="_blank" rel="noopener">{m.params.oracle.slice(0, 8)}…</a> · IRM <a href={`${EXPLORER}/address/${m.params.irm}`} target="_blank" rel="noopener">{m.params.irm.slice(0, 8)}…</a> · <a href={`https://app.morpho.org/hyperevm/market/${m.id}`} target="_blank" rel="noopener">Open on Morpho</a>
        </p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
        {stats.map(([k, v]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 18, fontWeight: 600 }}>{v}</div></div>)}
      </div>
      <div className="card" style={card}>
        <div className="label">Risk notes</div>
        {flags.length === 0 ? <span style={{ fontSize: 14, color: "var(--ink-2)" }}>Nothing stands out right now.</span> :
          flags.map((f) => <div key={f.text} style={{ display: "flex", gap: 10, fontSize: 14, lineHeight: 1.5 }}><span className={`pill ${f.level === "warn" ? "pill-thin" : "pill-mod"}`} style={{ flexShrink: 0 }}>{f.level === "warn" ? "Watch" : "Note"}</span>{f.text}</div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
        <div className="card" style={card}>
          <div className="label">Rate curve</div>
          <div className="num" style={{ fontSize: 14, lineHeight: 1.8 }}>Now ({pc(x.utilization)} used): <b>{x.rateNow.toFixed(2)}%</b><br />At 90% used (target): {x.rateAt90.toFixed(2)}%<br />At 100% used: {x.rateAt100.toFixed(2)}%</div>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Morpho&apos;s adaptive curve: past 90% the rate jumps up to 4×, and the target rate itself drifts while utilization stays away from 90%.</span>
        </div>
        <div className="card" style={card}>
          <div className="label">Vaults lending here</div>
          {x.vaults.length === 0 ? <span style={{ fontSize: 14, color: "var(--muted)" }}>No tracked vault supplies this market; supply comes from direct lenders.</span> :
            x.vaults.map((v) => <Link key={v.address} href={`/vaults/${v.address}`} className="num" style={{ fontSize: 14, display: "flex", justifyContent: "space-between" }}><span>{v.name}</span><span>{usd(v.usd)} · {pc(v.share)}</span></Link>)}
        </div>
      </div>
      <div className="card" style={card}>
        <div className="label">Largest borrowers</div>
        {x.top.length === 0 ? <span style={{ fontSize: 14, color: "var(--muted)" }}>None in Amphora&apos;s borrower index yet.</span> : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 420 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Borrower", "Debt", "Share", "Health"].map((h) => <th key={h} style={{ padding: "6px 8px" }}>{h}</th>)}</tr></thead>
            <tbody>{x.top.map((t) => <tr key={t.owner} style={{ borderTop: "1px solid var(--line)" }}><td className="num" style={{ padding: 8 }}>{t.owner.slice(0, 6)}…{t.owner.slice(-4)}</td><td className="num" style={{ padding: 8 }}>{usd(t.debtUsd)}</td><td className="num" style={{ padding: 8 }}>{pc(t.share)}</td><td className="num" style={{ padding: 8, color: t.hf < 1.1 ? "var(--err-fg)" : t.hf < 1.3 ? "var(--warn-fg)" : undefined }}>{Number.isFinite(t.hf) ? t.hf.toFixed(2) : "—"}</td></tr>)}</tbody>
          </table>
        )}
        <span style={{ fontSize: 12, color: "var(--muted)" }}>From Amphora&apos;s on-chain borrower index; health uses this market&apos;s oracle and LLTV.</span>
      </div>
      {x.liquidations.length > 0 && (
        <div className="card" style={card}>
          <div className="label">Recent liquidations</div>
          {x.liquidations.map((l) => <a key={l.tx} href={`${EXPLORER}/tx/${l.tx}`} target="_blank" rel="noopener" className="num" style={{ fontSize: 13 }}>Block {l.block.toLocaleString("en-US")} · {l.borrower.slice(0, 6)}…{l.borrower.slice(-4)}</a>)}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/morpho">All markets</Link> · <Link href="/vaults">Vault X-ray</Link> · <Link href="/oracles">Oracle monitor</Link> · Not advice.</p>
    </main>
  );
}
