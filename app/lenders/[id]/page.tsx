import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { aaveXray, branchFlags, felixXray, reserveFlags, XRAY_LENDERS, type XrayLender } from "@/lib/lenderXray";
import { loadRisk } from "@/lib/riskdata";
import { paramFeed } from "@/lib/paramWatch";
import { readIndex } from "@/lib/borrowerIndex";
import { EXPLORER } from "@/lib/chains";
import type { Flag } from "@/lib/vaultFlags";
import { badDebt } from "@/lib/badDebt";

export const revalidate = 300;
export const maxDuration = 60;

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);
const pc = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;
const cap = (u: number | null) => (u == null ? "none" : u >= 1 ? "full" : pc(u));
const SITE: Record<XrayLender, string> = { hyperlend: "https://app.hyperlend.finance", hypurrfi: "https://app.hypurr.fi", felix: "https://www.usefelix.xyz" };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = (await params).id as XrayLender;
  const name = XRAY_LENDERS[id];
  return name ? { title: `${name} · lender X-ray`, description: `${name} on HyperEVM: every market's risk settings, usage, caps and oracle, recent parameter changes and liquidations, read on-chain.`, alternates: { canonical: `/lenders/${id}` } } : { title: "Lender not found" };
}

function Flags({ flags }: { flags: Flag[] }) {
  return (
    <div className="card" style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="label">Risk notes</div>
      {flags.length === 0 ? <span style={{ fontSize: 14, color: "var(--ink-2)" }}>Nothing stands out right now.</span> :
        flags.slice(0, 12).map((f) => <div key={f.text} style={{ display: "flex", gap: 10, fontSize: 14, lineHeight: 1.5 }}><span className={`pill ${f.level === "warn" ? "pill-thin" : "pill-mod"}`} style={{ flexShrink: 0 }}>{f.level === "warn" ? "Watch" : "Note"}</span>{f.text}</div>)}
    </div>
  );
}

export default async function Lender({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id as XrayLender;
  const name = XRAY_LENDERS[id];
  if (!name) notFound();
  const [risk, feed, idx, bd] = await Promise.all([loadRisk(14).catch(() => []), paramFeed().catch(() => ({ events: [] })), readIndex().catch(() => null), badDebt().catch(() => null)]);
  const myBad = bd?.byProtocol.find((p) => p.protocolId === id);
  const mids = Object.fromEntries(risk.map((r) => [r.coin, r.mid])) as Record<string, number>;
  const changes = feed.events.filter((e) => e.protocolId === id).slice(0, 10);
  const liqs = (idx?.liqs ?? []).filter((l) => l.protocol === id).slice(-10).reverse();
  const card: React.CSSProperties = { padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10, overflowX: "auto" };
  const th = (h: string) => <th key={h} style={{ padding: "6px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>;
  const td: React.CSSProperties = { padding: "8px", whiteSpace: "nowrap" };

  let body: React.ReactNode, flags: Flag[] = [], stats: [string, string][] = [];
  try {
  if (id === "felix") {
    const bs = await felixXray(mids);
    flags = branchFlags(bs);
    const coll = bs.reduce((a, b) => a + b.collateralUsd, 0), debt = bs.reduce((a, b) => a + b.debtUsd, 0);
    stats = [["Collateral", usd(coll)], ["feUSD minted", usd(debt)], ["Troves", String(bs.reduce((a, b) => a + b.troves, 0))], ["System ratio", debt > 0 ? pc(coll / debt) : "—"]];
    body = (
      <div className="card" style={card}>
        <div className="label">Branches</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
          <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Collateral", "Locked", "feUSD debt", "Troves", "Ratio", "Min (MCR)", "Critical (CCR)"].map(th)}</tr></thead>
          <tbody>{bs.map((b) => (
            <tr key={b.coll} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={{ ...td, fontWeight: 600 }}>{b.coll}{b.shutdown ? " · shut down" : ""}</td><td className="num" style={td}>{usd(b.collateralUsd)}</td><td className="num" style={td}>{usd(b.debtUsd)}</td>
              <td className="num" style={td}>{b.troves}</td><td className="num" style={{ ...td, color: b.tcr < b.ccr ? "var(--err-fg)" : undefined }}>{b.debtUsd > 0 ? pc(b.tcr) : "—"}</td><td className="num" style={td}>{pc(b.mcr)}</td><td className="num" style={td}>{pc(b.ccr)}</td>
            </tr>))}</tbody>
        </table>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>Felix is a Liquity V2 fork: borrowers pick their own interest rate, and troves below the minimum ratio (MCR) are liquidated. Branch prices come from Felix&apos;s own feeds.</span>
      </div>
    );
  } else {
    const rs = await aaveXray(id);
    flags = reserveFlags(rs, risk, mids);
    const sup = rs.reduce((a, r) => a + r.supplyUsd, 0), bor = rs.reduce((a, r) => a + r.borrowUsd, 0);
    stats = [["Supplied", usd(sup)], ["Borrowed", usd(bor)], ["Utilization", sup > 0 ? pc(bor / sup) : "—"], ["Markets", String(rs.length)], ["Bad debt", bd ? usd(myBad?.shortfallUsd ?? 0) : "—"]];
    body = (
      <div className="card" style={card}>
        <div className="label">Markets</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 820 }}>
          <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Asset", "Supplied", "Borrowed", "Used", "Supply / borrow APY", "Max LTV", "Liq. at", "Bonus", "Caps used", "Oracle"].map(th)}</tr></thead>
          <tbody>{rs.filter((r) => r.supplyUsd >= 1000).map((r) => (
            <tr key={r.asset} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={{ ...td, fontWeight: 600 }}>{r.symbol}{r.paused ? " · paused" : r.frozen ? " · frozen" : ""}</td>
              <td className="num" style={td}>{usd(r.supplyUsd)}</td><td className="num" style={td}>{usd(r.borrowUsd)}</td>
              <td className="num" style={{ ...td, color: r.utilization > 0.95 ? "var(--err-fg)" : undefined }}>{pc(r.utilization)}</td>
              <td className="num" style={td}>{r.supplyApy.toFixed(2)}% / {r.borrowing ? `${r.borrowApy.toFixed(2)}%` : "off"}</td>
              <td className="num" style={td}>{r.collateral && r.maxLtv > 0 ? pc(r.maxLtv) : "—"}</td><td className="num" style={td}>{r.collateral ? pc(r.liqThreshold, 1) : "—"}</td>
              <td className="num" style={td}>{r.collateral ? pc(r.liqBonus, 1) : "—"}</td>
              <td className="num" style={td}>{cap(r.supplyCapUse)} / {r.borrowing ? cap(r.borrowCapUse) : "—"}</td>
              <td style={td}><a href={`${EXPLORER}/address/${r.oracle}`} target="_blank" rel="noopener" className="num">${r.priceUsd >= 100 ? r.priceUsd.toFixed(0) : r.priceUsd.toFixed(3)}</a></td>
            </tr>))}</tbody>
        </table>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>Caps used: supply / borrow cap usage. Oracle links to the price source the lender reads for each asset.</span>
      </div>
    );
  }
  } catch {
    // The chain read failed (RPC hiccup): show the page shell instead of an error; it refreshes within minutes.
    body = <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>Live data is temporarily unavailable. This page refreshes every few minutes.</div>;
  }

  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="lx" /><Wordmark size={22} /></Link>
      <div>
        <div className="label"><Link href="/lenders">Lender X-ray</Link> · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 58px)", lineHeight: 1.04, display: "flex", alignItems: "center", gap: 12 }}><Logo name={name} size={46} />{name}</h1>
        <p style={{ margin: "8px 0 0", fontSize: 14, color: "var(--muted)" }}>Read on-chain, refreshed every 5 minutes · <a href={SITE[id]} target="_blank" rel="noopener">{name}&apos;s app</a></p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        {stats.map(([k, v]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 18, fontWeight: 600 }}>{v}</div></div>)}
      </div>
      <Flags flags={flags} />
      {body}
      {id !== "felix" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
          <div className="card" style={card}>
            <div className="label">Recent parameter changes</div>
            {changes.length === 0 ? <span style={{ fontSize: 14, color: "var(--muted)" }}>None recorded yet. <Link href="/changes">All changes</Link></span> :
              changes.map((e, i) => <div key={i} className="num" style={{ fontSize: 13 }}><b>{e.subject}</b> {e.field}: {e.from} → {e.to} <span style={{ color: "var(--muted)" }}>· {new Date(e.at).toISOString().slice(0, 10)}</span></div>)}
          </div>
          <div className="card" style={card}>
            <div className="label">Recent liquidations</div>
            {liqs.length === 0 ? <span style={{ fontSize: 14, color: "var(--muted)" }}>None in Amphora&apos;s index so far. <Link href="/radar">Liquidation radar</Link></span> :
              liqs.map((l) => <a key={l.tx} href={`${EXPLORER}/tx/${l.tx}`} target="_blank" rel="noopener" className="num" style={{ fontSize: 13 }}>Block {l.block.toLocaleString("en-US")} · {l.borrower.slice(0, 6)}…{l.borrower.slice(-4)}</a>)}
          </div>
        </div>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/lenders">All lenders</Link> · <Link href="/vaults">Vault X-ray</Link> · <Link href="/app/borrow">Compare borrow rates</Link> · Not advice.</p>
    </main>
  );
}
