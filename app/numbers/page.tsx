import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { alertSubscribers, readStats } from "@/lib/stats";
import { rateSeries } from "@/lib/rateHistory";
import { usd } from "@/lib/format";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Amphora in numbers",
  description: "Public, live numbers for Amphora: wallets, transactions and volume signed through the app, and the cheapest stablecoin borrow rate on HyperEVM day by day.",
  alternates: { canonical: "/numbers" }
};

const FEATURE_NAMES: Record<string, string> = { borrow: "Borrow", repay: "Repay", refinance: "Refinance", felix: "Felix", swap: "Swap", lend: "Earn", stake: "Stake", leverage: "Leverage", hedge: "Hedge", bridge: "Bridge", claim: "Claims", other: "Other" };

export default async function Numbers() {
  const DAYS = 90;
  const [s, subs, usdc] = await Promise.all([readStats(DAYS), alertSubscribers(), rateSeries("USDC", 30).catch(() => [])]);
  const tx: Record<string, number> = {}, vol: Record<string, number> = {};
  for (const d of s.days) { for (const [k, v] of Object.entries(d.tx)) tx[k] = (tx[k] ?? 0) + v; for (const [k, v] of Object.entries(d.usd)) vol[k] = (vol[k] ?? 0) + v; }
  const txTotal = Object.values(tx).reduce((a, b) => a + b, 0), volTotal = Object.values(vol).reduce((a, b) => a + b, 0);
  const daily = s.days.map((d) => ({ day: d.day, n: Object.values(d.tx).reduce((a, b) => a + b, 0) }));
  const maxN = Math.max(1, ...daily.map((d) => d.n));
  // Cheapest open USDC borrow rate each day across lenders (HYPE collateral), from Amphora's own recorded history.
  const byDay = new Map<string, { apy: number; name: string }>();
  for (const l of usdc) for (const [t, apy] of l.points) {
    const d = new Date(t).toISOString().slice(0, 10), cur = byDay.get(d);
    if (!cur || apy < cur.apy) byDay.set(d, { apy, name: l.name });
  }
  const best = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  const lo = Math.min(...best.map(([, v]) => v.apy), 99), hi = Math.max(...best.map(([, v]) => v.apy), 0);
  const W = 640, H = 140;
  const path = best.map(([, v], i) => `${i ? "L" : "M"}${((i / Math.max(1, best.length - 1)) * W).toFixed(1)},${(H - 8 - ((v.apy - lo) / (hi - lo || 1)) * (H - 16)).toFixed(1)}`).join(" ");
  const card: React.CSSProperties = { padding: "16px 18px" };
  const features = Object.entries(tx).sort((a, b) => b[1] - a[1]);

  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="nm" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Public · updated every 10 minutes</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(42px, 7vw, 68px)", lineHeight: 1.02 }}>Amphora in numbers</h1>
        <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6, color: "var(--ink-2)", maxWidth: 620 }}>Counted from transactions people sign in the app over the last {DAYS} days. Wallets are counted, never listed; volume is the USD value Amphora sees at signing.</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        {[["Wallets", s.uniqueWallets.toLocaleString("en-US")], ["Transactions", txTotal.toLocaleString("en-US")], ["Volume routed", usd(volTotal, true)], ["Phones with alerts", subs.toLocaleString("en-US")]].map(([l, v]) => (
          <div key={l} className="card" style={card}><div style={{ fontSize: 13, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 30, fontWeight: 600 }}>{v}</div></div>
        ))}
      </div>
      <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Transactions per day</div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 120 }} role="img" aria-label={`Daily transactions over ${DAYS} days, peak ${maxN}`}>
          {daily.map((d) => <div key={d.day} title={`${d.day}: ${d.n}`} style={{ flex: 1, height: `${Math.max(2, (d.n / maxN) * 100)}%`, background: d.n ? "var(--aqua-deep)" : "var(--line-2)", borderRadius: 2 }} />)}
        </div>
        <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}><span>{daily[0]?.day}</span><span>{daily.at(-1)?.day}</span></div>
      </div>
      {features.length > 0 && (
        <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="label">What people do</div>
          {features.map(([k, n]) => (
            <div key={k} style={{ display: "grid", gridTemplateColumns: "100px 1fr 90px", alignItems: "center", gap: 10, fontSize: 14 }}>
              <span>{FEATURE_NAMES[k] ?? k}</span>
              <div className="bar-track" style={{ height: 8 }}><div style={{ height: 8, borderRadius: 4, width: `${(n / Math.max(1, features[0][1])) * 100}%`, background: "var(--aqua-deep)" }} /></div>
              <span className="num" style={{ textAlign: "right" }}>{n.toLocaleString("en-US")} · {usd(vol[k] ?? 0, true)}</span>
            </div>
          ))}
        </div>
      )}
      {best.length > 1 && (
        <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <div className="label">Cheapest USDC borrow on HyperEVM, daily</div>
            <span className="num" style={{ fontSize: 14 }}>today {best.at(-1)![1].apy.toFixed(2)}% · {best.at(-1)![1].name}</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Cheapest USDC borrow rate over 30 days">
            <path d={path} fill="none" stroke="var(--aqua-deep)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}><span>{best[0][0]} · low {lo.toFixed(2)}%</span><span>high {hi.toFixed(2)}%</span></div>
        </div>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Amphora is non-custodial: these are actions users signed from their own wallets. <Link href="/app">Open the app</Link> · <Link href="/security">Security</Link></p>
    </main>
  );
}
