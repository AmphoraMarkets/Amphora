import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { morphoMarkets } from "@/lib/morphoApi";

export const revalidate = 300;
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Morpho market X-ray",
  description: "Every Morpho Blue market on HyperEVM with liquidity: collateral, LLTV, usage and borrow rate, each with its own X-ray page.",
  alternates: { canonical: "/morpho" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);

export default async function Markets() {
  const mm = (await morphoMarkets().catch(() => [])).filter((m) => m.collateral.symbol && m.liquidityUsd >= 1000).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="mxl" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Morpho market X-ray · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Every isolated market, opened up.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Each Morpho market pairs one collateral with one loan asset. Open one to see its rate curve, which vaults lend into it, its biggest borrowers and how close they are to liquidation.</p>
      </div>
      {mm.map((m) => (
        <Link key={m.id} href={`/morpho/${m.id}`} className="card" style={{ padding: 14, display: "grid", gridTemplateColumns: "1fr auto auto", gap: 12, alignItems: "center", textDecoration: "none", color: "inherit" }}>
          <div><div style={{ fontSize: 16, fontWeight: 600 }}>{m.collateral.symbol} / {m.loan.symbol}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>liquidation at {Math.round(m.lltv * 1000) / 10}% LTV · {usd(m.liquidityUsd)} available</div></div>
          <span className="num" style={{ fontSize: 13, color: "var(--muted)" }}>borrow</span>
          <span className="num" style={{ fontWeight: 600 }}>{m.borrowApy.toFixed(2)}%</span>
        </Link>
      ))}
    </main>
  );
}
