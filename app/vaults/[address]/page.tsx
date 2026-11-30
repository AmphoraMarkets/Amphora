import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { morphoVaults } from "@/lib/morphoApi";
import { loadRisk } from "@/lib/riskdata";
import { vaultFlags } from "@/lib/vaultFlags";
import { EXPLORER } from "@/lib/chains";
import { VaultStressCard } from "@/components/VaultStressCard";

export const revalidate = 300;
export const maxDuration = 60;

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);
const pc = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;

async function find(address: string) {
  const v = await morphoVaults().catch(() => []);
  return v.find((x) => x.address.toLowerCase() === address.toLowerCase()) ?? null;
}

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }): Promise<Metadata> {
  const v = await find((await params).address);
  return v ? { title: `${v.name} · vault X-ray`, description: `Where ${v.name} lends your ${v.asset.symbol}, how much can be withdrawn now, and its risk notes.`, alternates: { canonical: `/vaults/${v.address}` } } : { title: "Vault not found" };
}

export default async function Vault({ params }: { params: Promise<{ address: string }> }) {
  const v = await find((await params).address);
  if (!v) notFound();
  const risk = await loadRisk(14).catch(() => []);
  const flags = vaultFlags(v, risk);
  const card: React.CSSProperties = { padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 };
  const stats: [string, string][] = [
    ["Deposits", usd(v.tvlUsd)], ["APY (net of fee)", pc(v.apy / 100, 2)],
    ["Withdrawable now", v.liquidShare != null ? pc(v.liquidShare, 0) : "—"],
    ["Room to deposit", v.roomUsd == null ? "—" : v.roomUsd < 10 ? "Full" : v.roomUsd > 1e12 ? "No cap" : usd(v.roomUsd)],
    ["Performance fee", v.fee != null ? pc(v.fee, 0) : "—"], ["Curator", v.curator || "—"]
  ];
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="vx" /><Wordmark size={22} /></Link>
      <div>
        <div className="label"><Link href="/vaults">Vault X-ray</Link> · Morpho on HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(36px, 6vw, 56px)", lineHeight: 1.04, display: "flex", alignItems: "center", gap: 12 }}><Logo name={/felix/i.test(v.name) ? "Felix" : "Morpho"} size={44} />{v.name}</h1>
        <p style={{ margin: "8px 0 0", fontSize: 14, color: "var(--muted)" }}>{v.asset.symbol} vault · <a href={`${EXPLORER}/address/${v.address}`} target="_blank" rel="noopener" className="num">{v.address.slice(0, 8)}…{v.address.slice(-6)}</a> · read on-chain, refreshed every 5 minutes</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        {stats.map(([k, val]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 18, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>{val}</div></div>)}
      </div>
      <div className="card" style={card}>
        <div className="label">Risk notes</div>
        {flags.length === 0 ? <span style={{ fontSize: 14, color: "var(--ink-2)" }}>Nothing stands out: diversified, liquid and within depth-based limits.</span> :
          flags.map((f) => <div key={f.text} style={{ display: "flex", gap: 10, fontSize: 14, lineHeight: 1.5 }}><span className={`pill ${f.level === "warn" ? "pill-thin" : "pill-mod"}`} style={{ flexShrink: 0 }}>{f.level === "warn" ? "Watch" : "Note"}</span>{f.text}</div>)}
      </div>
      {v.alloc && (
        <div className="card" style={{ ...card, overflowX: "auto" }}>
          <div className="label">Where the money is lent</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Collateral", "Share", "Amount", "LLTV", "Supply APY", "Borrowed", "Withdrawable"].map((h) => <th key={h} style={{ padding: "6px 8px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
            <tbody>
              {v.alloc.filter((a) => a.usd >= 1).map((a) => (
                <tr key={a.marketId} style={{ borderTop: "1px solid var(--line)" }}>
                  <td style={{ padding: "8px", fontWeight: 600 }}>{a.collateral === "idle" ? "Idle (not lent)" : <Link href={`/morpho/${a.marketId}`}>{a.collateral}</Link>}</td>
                  <td className="num" style={{ padding: "8px" }}><span style={{ display: "inline-block", width: 48, height: 6, borderRadius: 3, background: "var(--surface-2)", marginRight: 6, verticalAlign: "middle" }}><span style={{ display: "block", width: `${Math.max(2, a.share * 100)}%`, height: "100%", borderRadius: 3, background: "var(--aqua)" }} /></span>{pc(a.share, 0)}</td>
                  <td className="num" style={{ padding: "8px" }}>{usd(a.usd)}</td>
                  <td className="num" style={{ padding: "8px" }}>{a.collateral === "idle" ? "—" : pc(a.lltv, 1)}</td>
                  <td className="num" style={{ padding: "8px" }}>{a.collateral === "idle" ? "0%" : pc(a.supplyApy / 100, 2)}</td>
                  <td className="num" style={{ padding: "8px", color: a.utilization > 0.95 ? "var(--err-fg)" : undefined }}>{pc(a.utilization, 0)}</td>
                  <td className="num" style={{ padding: "8px" }}>{usd(a.liquidUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>&ldquo;Withdrawable&rdquo; is the part of the vault&apos;s supply in each market that borrowers have not taken. Oracle per market: {v.alloc.filter((a) => a.collateral !== "idle").map((a) => <a key={a.marketId} href={`${EXPLORER}/address/${a.oracle}`} target="_blank" rel="noopener" style={{ marginRight: 8 }}>{a.collateral}</a>)}</span>
        </div>
      )}
      <VaultStressCard address={v.address} />
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href={`/app/earn?tab=pools&asset=${v.asset.symbol === "WHYPE" ? "HYPE" : v.asset.symbol === "USD₮0" ? "USDT0" : v.asset.symbol}`}>Deposit or compare in Earn</Link> · <Link href="/vaults">All vaults</Link> · Not advice; check the curator&apos;s own docs too.</p>
    </main>
  );
}
