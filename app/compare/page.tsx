import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { COLLS, IDS, LENDERS, PAIRS, compareData, parsePair } from "@/lib/compare";

export const revalidate = 300;
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Compare HyperEVM lenders",
  description: "HyperLend, HypurrFi, Felix, Morpho and Euler side by side: live borrow rates against HYPE, BTC and ETH, max LTV, safety grade and bad debt.",
  alternates: { canonical: "/compare" }
};

export default async function CompareIndex() {
  const d = await compareData();
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "40px 20px 100px" }}>
      <div className="label">Compare lenders · live</div>
      <h1 className="serif" style={{ margin: "6px 0 14px", fontSize: "clamp(40px, 6.5vw, 72px)", lineHeight: 0.98 }}>Every HyperEVM <em className="grad">lender.</em></h1>
      <p style={{ margin: "0 0 22px", fontSize: 17, lineHeight: 1.65, color: "var(--ink-2)" }}>Cheapest open stablecoin loan per collateral right now, with each lender&apos;s safety grade. Pick a pair below for the full side-by-side.</p>
      <div className="card" tabIndex={0} role="region" aria-label="Lenders compared: cheapest loan per collateral and grade" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
          <thead><tr style={{ textAlign: "left" }}><th style={{ padding: "12px 16px" }}>Lender</th>{COLLS.map((c) => <th key={c} style={{ padding: "12px 16px" }}>vs {c}</th>)}<th style={{ padding: "12px 16px" }}>Grade</th></tr></thead>
          <tbody>
            {IDS.map((id) => (
              <tr key={id} style={{ borderTop: "1px solid var(--line)" }}>
                <th scope="row" style={{ padding: "12px 16px", textAlign: "left" }}><span style={{ display: "flex", alignItems: "center", gap: 8 }}><Logo name={LENDERS[id].name} size={22} />{LENDERS[id].name}</span></th>
                {COLLS.map((c) => { const b = d[id].best[c]; return <td key={c} className="num" style={{ padding: "12px 16px", color: b?.open ? "var(--ink)" : "var(--muted)" }}>{b ? `${b.apy.toFixed(2)}%${b.open ? "" : " (closed)"}` : "—"}</td>; })}
                <td style={{ padding: "12px 16px" }}>{d[id].grade ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="serif" style={{ margin: "40px 0 12px", fontSize: 30 }}>Head to head</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 }}>
        {PAIRS.map((x) => { const [a, b] = parsePair(x)!; return <Link key={x} href={`/compare/${x}`} className="card lift" style={{ padding: "12px 16px", textDecoration: "none", color: "inherit", fontWeight: 600 }}>{LENDERS[a].name} vs {LENDERS[b].name}</Link>; })}
      </div>
    </main>
  );
}
