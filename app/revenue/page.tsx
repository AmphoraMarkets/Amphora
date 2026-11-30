import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { revenue, type Revenue } from "@/lib/revenue";
import { EXPLORER } from "@/lib/chains";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Amphora revenue",
  description: "What Amphora earns, in the open: liquidation and soft-liquidation bonuses with the gas each cost, the vault's performance fee and the keeper's balance, with every transaction linked.",
  alternates: { canonical: "/revenue" }
};

const usd = (n: number) => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`);
const KIND: Record<string, string> = { liquidation: "Liquidations", "soft-liquidation": "Soft liquidations" };

export default async function RevenuePage() {
  let r: Revenue | null = null;
  try { r = await revenue(); } catch { /* below */ }
  const sources: [string, boolean, string, string | null][] = r ? [
    ["Liquidations", r.live.liquidator, "Bonus from liquidating Morpho loans past their LLTV, with no capital (AmphoraLiquidator).", "liquidation"],
    ["Soft liquidations", r.live.softLiquidator, "Bonus from Morpho pre-liquidations borrowers opted into (AmphoraPreLiquidator).", "soft-liquidation"],
    ["Vault fee", r.live.vault, "10% of the interest the Amphora USDC vault earns for depositors.", null],
    ["Free for users", true, "Auto-protect, auto-refinance, alerts, grades, data and the API cost users nothing.", null]
  ] : [];
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="rv" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Transparency · Revenue</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Every dollar we make, on the record.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Amphora earns where it does work on-chain, never from your deposits or loans directly. Each earning transaction is listed below with its gas cost and a link to the chain.</p>
      </div>
      {!r ? <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            {[["Earned, all time", usd(r.totals.earnedUsd + (r.vault?.accruedUsd ?? 0))], ["Last 30 days (keepers)", usd(r.totals.last30Usd)], ["Gas spent", `${r.totals.gasHype.toFixed(4)} HYPE`], ["Vault fee accrued", r.vault ? usd(r.vault.accruedUsd) : "—"], ["Keeper balance", r.keeper ? `${r.keeper.balanceHype.toFixed(3)} HYPE` : "—"]].map(([k, v]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 19, fontWeight: 600 }}>{v}</div></div>)}
          </div>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="label">Sources</div>
            {sources.map(([k, live, d, kind]) => { const t = kind ? r!.totals.byKind[kind] : null; return <div key={k} style={{ display: "flex", gap: 10, fontSize: 14, alignItems: "baseline" }}><span className={`pill ${live ? "pill-deep" : "pill-mod"}`} style={{ flexShrink: 0 }}>{live ? "Live" : "Soon"}</span><span><b>{k}.</b> {d}{t ? ` ${t.count} runs so far, ${usd(t.earnedUsd)}.` : ""}</span></div>; })}
          </div>
          <div className="card" style={{ overflowX: "auto" }}>
            <div className="label">Ledger</div>
            {r.ledger.length === 0 ? <div style={{ fontSize: 14, color: "var(--ink-2)", marginTop: 6 }}>No earning transactions yet. They appear here as soon as the keepers run.</div> : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 6, minWidth: 560 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Time (UTC)", "Source", "Market", "Earned", "Gas", "Tx"].map((h) => <th key={h} style={{ padding: 6 }}>{h}</th>)}</tr></thead>
                <tbody>{r.ledger.map((e) => <tr key={e.tx} style={{ borderTop: "1px solid var(--line)" }}><td className="num" style={{ padding: 6 }}>{new Date(e.t).toISOString().slice(0, 16).replace("T", " ")}</td><td style={{ padding: 6 }}>{KIND[e.kind]}</td><td style={{ padding: 6 }}>{e.market}</td><td className="num" style={{ padding: 6, fontWeight: 600 }}>{usd(e.earnedUsd)}</td><td className="num" style={{ padding: 6 }}>{e.gasHype.toFixed(5)} HYPE</td><td style={{ padding: 6 }}><a href={`${EXPLORER}/tx/${e.tx}`} target="_blank" rel="noopener">{e.tx.slice(0, 10)}…</a></td></tr>)}</tbody>
              </table>
            )}
          </div>
          {(r.vault || r.keeper) && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{r.vault && <>Vault <a href={`${EXPLORER}/address/${r.vault.address}`} target="_blank" rel="noopener">{r.vault.address.slice(0, 10)}…</a> ({usd(r.vault.tvlUsd)}, fee {r.vault.feePct}%). </>}{r.keeper && <>Keeper <a href={`${EXPLORER}/address/${r.keeper.address}`} target="_blank" rel="noopener">{r.keeper.address.slice(0, 10)}…</a>.</>}</p>}
        </>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/liquidators">Liquidator analytics</Link> · <Link href="/vault">Amphora vault</Link> · <Link href="/security">Security</Link></p>
    </main>
  );
}
