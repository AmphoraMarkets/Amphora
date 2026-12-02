import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { vaultPlan, AMPHORA_VAULT, LAUNCH_CAP_USD, OWN_MARKETS, OWN_MARKET_CAP, type Plan } from "@/lib/curator";
import { EXPLORER } from "@/lib/chains";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Amphora USDC vault",
  description: "A Morpho vault on HyperEVM curated by Amphora's rules: only A or B graded USDC markets, caps sized to real order-book depth, and automatic exits when a market's grade falls.",
  alternates: { canonical: "/vault" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${(n / 1e3).toFixed(0)}K`);

export default async function VaultPage() {
  let p: Plan | null = null;
  const size = LAUNCH_CAP_USD > 0 ? LAUNCH_CAP_USD : 1_000_000;
  try { p = await vaultPlan(size); } catch { /* below */ }
  const rules = [
    ["Only well-graded markets", "USDC markets graded A or B on Amphora's safety grades, with collateral that trades on Hyperliquid (or a dollar stable)."],
    ["Caps from real depth", "Each collateral coin gets a quarter of its bid depth within 2% on Hyperliquid, split across the markets that use it, so a liquidation of the vault's share can clear near the oracle price. No market above 40% of the vault."],
    ["Best rate inside the caps", "Within those caps, deposits go where the supply APY is highest; the book is rebalanced when it drifts more than 5%."],
    ["Out fast, in slowly", "If a market falls below B its cap is cut to zero at once and the money moves out. New or larger caps wait the vault's 3-day timelock, visible on-chain before they apply."],
    ...(OWN_MARKETS.length ? [["Amphora's own markets", `Markets Amphora created on Morpho are too new to grade, so the vault lends at most ${usd(OWN_MARKET_CAP)} into each, sized by the same depth rule, until they build a track record. Their oracle reads Hyperliquid's own oracle price and has no owner.`]] : []),
    ...(LAUNCH_CAP_USD > 0 ? [["Small at launch", `All caps together stay under ${usd(LAUNCH_CAP_USD)} and no collateral coin takes more than 40% of that, until the vault has a track record. Deposits above the limit are refused, not queued.`]] : []),
    ["Fee", "10% of interest earned, nothing on deposits or withdrawals. Fees go to the Amphora Safe, which also owns the vault."]
  ];
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div className="label">Amphora USDC vault · Morpho · HyperEVM · {AMPHORA_VAULT ? "live" : "launching"}</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Lending, sized to the book.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Most vaults cap markets by judgment. This one follows written rules that a keeper applies every 30 minutes, using the same grades and order-book depth you can check on Amphora.</p>
      </div>
      {AMPHORA_VAULT ? (
        <div className="card" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Logo name="Morpho" size={28} /><span style={{ flex: 1, fontSize: 14 }}>Vault <a href={`${EXPLORER}/address/${AMPHORA_VAULT}`} target="_blank" rel="noopener" className="num">{AMPHORA_VAULT.slice(0, 10)}…</a></span>
          <Link prefetch={false} href="/app/earn?tab=pools&asset=USDC" className="btn btn-dark">Deposit USDC</Link><Link href={`/vaults/${AMPHORA_VAULT}`} className="btn btn-ghost">X-ray</Link>
        </div>
      ) : <div className="card" style={{ fontSize: 14, background: "var(--warn-bg)", color: "var(--warn-fg)" }}>Not deployed yet. Below is the book it would hold today, computed live from the rules.</div>}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Rules</div>
        {rules.map(([k, v]) => <div key={k} style={{ fontSize: 14, lineHeight: 1.55 }}><b>{k}.</b> {v}</div>)}
      </div>
      {p && (
        <div className="card" style={{ overflowX: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}><div className="label">Target book at {usd(size)}</div><span className="num" style={{ fontSize: 14 }}>Blended supply APY <b>{p.blendedApy.toFixed(2)}%</b> before fee</span></div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 8, minWidth: 620 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Market", "Grade", "Cap", "Target", "Supply APY", "Why this cap"].map((h) => <th key={h} style={{ padding: 6 }}>{h}</th>)}</tr></thead>
            <tbody>{p.rows.map((r) => (
              <tr key={r.market.id} style={{ borderTop: "1px solid var(--line)" }}>
                <td style={{ padding: 6 }}><Link href={`/morpho/${r.market.id}`}>{r.market.collateral.symbol}/USDC · {Math.round(r.market.lltv * 1000) / 10}%</Link></td>
                <td className="num" style={{ padding: 6, fontWeight: 700 }}>{r.grade}</td>
                <td className="num" style={{ padding: 6 }}>{usd(r.capUsd)}</td>
                <td className="num" style={{ padding: 6, fontWeight: 600 }}>{r.targetUsd > 0 ? usd(r.targetUsd) : "—"}</td>
                <td className="num" style={{ padding: 6 }}>{r.supplyApy.toFixed(2)}%</td>
                <td style={{ padding: 6, color: "var(--muted)" }}>{r.reason}</td>
              </tr>
            ))}</tbody>
          </table>
          {p.idleUsd > 1 && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>{usd(p.idleUsd)} left unallocated by the caps and the 5% buffer.</div>}
        </div>
      )}
      {p && p.skipped.length > 0 && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="label">Left out</div>
          {p.skipped.slice(0, 12).map((s) => <div key={s.market.id} style={{ fontSize: 13 }}>{s.market.collateral.symbol}/USDC · {Math.round(s.market.lltv * 1000) / 10}% <span style={{ color: "var(--muted)" }}>· {s.reason}</span></div>)}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Built on Morpho&apos;s audited MetaMorpho V1.1 contracts; Amphora holds the curator and allocator roles, never your funds. Withdrawals depend on liquidity in the markets. <Link href="/grades">Grades</Link> · <Link href="/liquidation-map">Liquidation map</Link> · Not advice.</p>
    </main>
  );
}
