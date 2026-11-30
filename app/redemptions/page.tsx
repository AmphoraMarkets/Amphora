import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { queue, rateFor, type Queue } from "@/lib/felixRedemption";
import type { FelixBranch } from "@/lib/felix";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Felix redemption radar",
  description: "Felix troves by interest rate on each branch (HYPE, BTC, kHYPE): who is first in line for redemptions and what rate keeps 10%, 20% or 30% of the debt in front.",
  alternates: { canonical: "/redemptions" }
};
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${(n / 1e3).toFixed(0)}K`);

export default async function Redemptions() {
  const qs = (await Promise.all((["HYPE", "kHYPE", "BTC"] as FelixBranch[]).map((b) => queue(b).catch(() => null)))).filter((x): x is Queue => !!x);
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="rd" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Felix redemption radar</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>First in line pays least.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>On Felix anyone can swap feUSD for collateral at face value, taken from the troves with the lowest interest rates first. A low rate saves interest and buys you a place at the front of that line. Here is each branch&apos;s line, and the rate that puts a given share of debt in front of you.</p>
      </div>
      {qs.map((q) => {
        const max = Math.max(...q.buckets.map((b) => b.debt), 1);
        let acc = 0;
        return (
          <div key={q.branch} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}><Logo name="Felix" size={26} /><b style={{ fontSize: 17 }}>{q.branch} branch</b><span style={{ fontSize: 13, color: "var(--muted)" }}>{q.troves.length} troves · {usd(q.totalDebt)} feUSD</span></div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{[0.1, 0.2, 0.3].map((s) => <span key={s} className="pill pill-mod">{Math.round(s * 100)}% in front: {(rateFor(q, s) * 100).toFixed(1)}%</span>)}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {q.buckets.slice(0, 24).map((b) => { acc += b.debt; return (
                <div key={b.rate} style={{ display: "grid", gridTemplateColumns: "60px 1fr 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
                  <span className="num">{(b.rate * 100).toFixed(1)}%</span>
                  <div className="bar-track" style={{ height: 10 }}><div style={{ height: 10, borderRadius: 4, width: `${(b.debt / max) * 100}%`, background: acc / q.totalDebt < 0.1 ? "#E0704F" : acc / q.totalDebt < 0.3 ? "#F2B544" : "#22B39A" }} /></div>
                  <span className="num" style={{ color: "var(--muted)", textAlign: "right" }}>{usd(b.debt)} · {Math.round((acc / q.totalDebt) * 100)}% cum.</span>
                </div>
              ); })}
            </div>
          </div>
        );
      })}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Red: the first 10% of debt (redeemed first); amber up to 30%. Your own troves show their place on the <Link href="/app">dashboard</Link>, with auto-rate. Data read on-chain every 5 minutes.</p>
    </main>
  );
}
