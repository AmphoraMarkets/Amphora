import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { realYield, type YieldRow } from "@/lib/realYield";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Real yield vs advertised APY",
  description: "What Morpho vaults, HyperLend and HypurrFi pools on HyperEVM actually paid depositors over 7, 30 and 90 days, next to the APY they displayed.",
  alternates: { canonical: "/real-yield" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);
const p = (x: number | null) => (x == null ? "—" : `${x.toFixed(2)}%`);

export default async function RealYield() {
  const rows = (await realYield().catch(() => [] as YieldRow[])).filter((r) => r.tvlUsd >= 100_000).sort((a, b) => b.tvlUsd - a.tvlUsd);
  const vaults = rows.filter((r) => r.kind === "vault"), pools = rows.filter((r) => r.kind === "pool");
  const since = pools.map((r) => r.since).filter(Boolean).sort()[0];
  const Table = ({ list }: { list: YieldRow[] }) => (
    <div className="card" style={{ overflowX: "auto", padding: "8px 10px" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 640 }}>
        <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}><th style={{ padding: 6 }}>Where</th><th style={{ padding: 6 }}>Size</th><th style={{ padding: 6 }}>Shown now</th>{[7, 30, 90].map((d) => <th key={d} style={{ padding: 6 }}>{d}d paid / shown</th>)}<th /></tr></thead>
        <tbody>{list.map((r) => (
          <tr key={r.key} style={{ borderTop: "1px solid var(--line)" }}>
            <td style={{ padding: 6 }}><Link href={r.href} style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 600 }}><Logo name={r.kind === "vault" ? "Morpho" : r.name} size={16} />{r.name}{r.kind === "pool" ? ` ${r.asset}` : ""}</Link></td>
            <td className="num" style={{ padding: 6 }}>{usd(r.tvlUsd)}</td>
            <td className="num" style={{ padding: 6 }}>{p(r.nowApy)}</td>
            {r.windows.map((w) => <td key={w.days} className="num" style={{ padding: 6 }}><b style={{ color: w.realized != null && w.advertised != null && w.realized < w.advertised - Math.max(1, w.advertised * 0.2) ? "var(--err-fg)" : undefined }}>{p(w.realized)}</b> <span style={{ color: "var(--muted)" }}>/ {p(w.advertised)}</span></td>)}
            <td style={{ padding: 6 }}>{r.flag === "short" && <span className="pill pill-thin">Paid less</span>}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="ry" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Real yield · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>What it paid, not what it said.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          An APY is a snapshot. Here each vault and pool is measured by what a deposit actually grew by (share price or supply index), annualized, next to the average APY it showed over the same days.
          &quot;Paid less&quot; means the 30-day result fell short by more than a point and a fifth.
        </p>
      </div>
      {rows.length === 0 && <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div>}
      {vaults.length > 0 && <><div className="label" style={{ marginTop: 6 }}>Morpho vaults · net of fees</div><Table list={vaults} /></>}
      {pools.length > 0 && <><div className="label" style={{ marginTop: 6 }}>HyperLend and HypurrFi pools</div>{since ? null : <div style={{ fontSize: 13, color: "var(--muted)" }}>The public RPC keeps no history, so Amphora records each pool&apos;s index daily; paid figures appear after a week.</div>}<Table list={pools} /></>}
      {since && <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Pool indexes recorded since {since}.</p>}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Reward tokens are not included on either side. Past results do not promise future ones. <Link href="/app/earn">Earn</Link> · <Link href="/vaults">Vault X-ray</Link></p>
    </main>
  );
}
