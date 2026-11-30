import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import StatusSubscribe from "@/components/app/StatusSubscribe";
import { Logo } from "@/components/Logo";
import { grades, gradeHistory, type Grade } from "@/lib/grades";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Safety grades",
  description: "A–D safety grades for HyperLend, HypurrFi, Felix and every sizeable Morpho market on HyperEVM, from oracle health, liquidation depth, bad debt, withdrawals and borrower concentration.",
  alternates: { canonical: "/grades" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);
const TONE: Record<Grade["grade"], [string, string]> = { A: ["var(--ok-bg)", "var(--ok-fg)"], B: ["#e4eefc", "#1d4fa8"], C: ["var(--warn-bg)", "var(--warn-fg)"], D: ["var(--err-bg)", "var(--err-fg)"] };

function Badge({ g }: { g: Grade["grade"] }) {
  const [bg, fg] = TONE[g];
  return <span className="num" style={{ width: 34, height: 34, borderRadius: 10, display: "inline-grid", placeItems: "center", background: bg, color: fg, fontWeight: 700, fontSize: 18, flexShrink: 0 }}>{g}</span>;
}

export default async function GradesPage() {
  const [gs, hist] = await Promise.all([grades().catch(() => [] as Grade[]), gradeHistory().catch(() => [])]);
  const lenders = gs.filter((g) => g.kind === "lender").sort((a, b) => b.sizeUsd - a.sizeUsd);
  const markets = gs.filter((g) => g.kind === "morpho").sort((a, b) => b.sizeUsd - a.sizeUsd);
  const vaults = gs.filter((g) => g.kind === "vault").sort((a, b) => b.sizeUsd - a.sizeUsd);
  const spark = (key: string) => {
    const pts = hist.slice(-60).map((d) => d.s[key]).filter((x): x is number => typeof x === "number");
    if (pts.length < 2) return null;
    const W = 80, H = 22;
    return <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden><path d={pts.map((p, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * W} ${H - (p / 100) * H}`).join(" ")} fill="none" stroke="var(--muted)" strokeWidth="1.5" /></svg>;
  };
  const Row = ({ g }: { g: Grade }) => (
    <details className="card" style={{ padding: "12px 14px" }}>
      <summary style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", listStyle: "none" }}>
        <Badge g={g.grade} />
        {g.kind === "lender" ? <Logo name={g.name} size={22} /> : <Logo name="Morpho" size={22} />}
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{g.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{usd(g.sizeUsd)} {g.key === "felix" ? "collateral" : "supplied"} · score {Math.round(g.score * 100)}</div></div>
        {spark(g.key)}
      </summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
        {g.checks.map((c) => (
          <div key={c.key} style={{ display: "grid", gridTemplateColumns: "130px 60px 1fr", gap: 10, fontSize: 13, alignItems: "baseline" }}>
            <span style={{ color: "var(--muted)" }}>{c.label}</span>
            <span className="num" style={{ fontWeight: 600, color: c.score < 0.5 ? "var(--err-fg)" : c.score < 0.8 ? "var(--warn-fg)" : undefined }}>{Math.round(c.score * 100)}</span>
            <span>{c.note}</span>
          </div>
        ))}
        <Link href={g.href} style={{ fontSize: 13 }}>Open the X-ray →</Link>
      </div>
    </details>
  );
  return (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="gr" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Safety grades · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>One grade, five checks.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          Each lender and Morpho market is scored on its oracle, how its liquidation line compares with real order-book depth, bad debt, how much can be withdrawn now and how concentrated its borrowers are.
          A is 85+, B 70+, C 55+, D below. Tap a row for the reasons.
        </p>
      </div>
      <StatusSubscribe kind="system" />
      {gs.length === 0 && <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div>}
      {lenders.length > 0 && <div className="label" style={{ marginTop: 6 }}>Lenders</div>}
      {lenders.map((g) => <Row key={g.key} g={g} />)}
      {vaults.length > 0 && <div className="label" style={{ marginTop: 6 }}>Morpho vaults · from the markets they lend to</div>}
      {vaults.map((g) => <Row key={g.key} g={g} />)}
      {markets.length > 0 && <div className="label" style={{ marginTop: 6 }}>Morpho markets</div>}
      {markets.map((g) => <Row key={g.key} g={g} />)}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Weights: oracle 30, liquidation depth 30, bad debt 15, withdrawals 15, concentration 10; checks that do not apply are left out. Grades are a starting point for your own research, not advice. <Link href="/lenders">Lender X-ray</Link> · <Link href="/morpho">Morpho markets</Link></p>
    </main>
  );
}
