import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { alertSubscribers, readStats, FEATURES } from "@/lib/stats";
import { topClientErrors } from "@/lib/clientErrors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Stats", robots: { index: false, follow: false } };

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`);
const LABEL: Record<string, string> = { borrow: "Borrow", repay: "Repay / collateral", refinance: "Refinance", felix: "Felix", swap: "Swap", lend: "Lend", stake: "Stake", leverage: "Leverage", hedge: "Hedge", bridge: "Bridge", claim: "Elysium claim", other: "Other" };

/** Internal usage page for the Amphora team. Needs ?key=STATS_KEY. */
export default async function Stats({ searchParams }: { searchParams: Promise<{ key?: string; days?: string }> }) {
  const sp = await searchParams;
  if (!process.env.STATS_KEY || sp.key !== process.env.STATS_KEY) {
    return <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>Not found.</main>;
  }
  const days = Math.min(90, Math.max(7, Number(sp.days ?? 30)));
  const [s, subs, errs] = await Promise.all([readStats(days), alertSubscribers(), topClientErrors(Math.min(days, 14))]);
  const tx: Record<string, number> = {}, vol: Record<string, number> = {};
  for (const d of s.days) { for (const [k, v] of Object.entries(d.tx)) tx[k] = (tx[k] ?? 0) + v; for (const [k, v] of Object.entries(d.usd)) vol[k] = (vol[k] ?? 0) + v; }
  const txTotal = Object.values(tx).reduce((a, b) => a + b, 0), volTotal = Object.values(vol).reduce((a, b) => a + b, 0);
  const connects = s.days.reduce((a, d) => a + d.connects, 0);
  const maxW = Math.max(1, ...s.days.map((d) => d.wallets)), maxT = Math.max(1, ...s.days.map((d) => Object.values(d.tx).reduce((a, b) => a + b, 0)));
  const card: React.CSSProperties = { padding: "14px 16px" };
  return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={24} id="st" /><Wordmark size={21} /><span className="label" style={{ marginLeft: 6 }}>Stats · internal</span></Link>
        <div style={{ display: "flex", gap: 6 }}>{[7, 30, 90].map((d) => <Link key={d} href={`/stats?key=${encodeURIComponent(sp.key!)}&days=${d}`} className={d === days ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 38, padding: "0 14px", fontSize: 13 }}>{d}d</Link>)}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        {[["Unique wallets", s.uniqueWallets.toLocaleString()], ["Wallet connects", connects.toLocaleString()], ["Transactions", txTotal.toLocaleString()], ["Tracked volume", usd(volTotal)], ["Alert subscribers", subs.toLocaleString()]].map(([l, v]) => (
          <div key={l} className="card" style={card}><div style={{ fontSize: 12, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 26, fontWeight: 600 }}>{v}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>last {days} days</div></div>
        ))}
      </div>
      <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Daily wallets (bars) and transactions (dots)</div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 140 }}>
          {s.days.map((d) => {
            const t = Object.values(d.tx).reduce((a, b) => a + b, 0);
            return (
              <div key={d.day} title={`${d.day}: ${d.wallets} wallets, ${t} tx`} style={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", position: "relative" }}>
                <div style={{ position: "absolute", bottom: `${(t / maxT) * 92}%`, width: 6, height: 6, borderRadius: 3, background: "#8C82FF" }} />
                <div style={{ width: "100%", height: `${(d.wallets / maxW) * 100}%`, minHeight: d.wallets ? 2 : 0, borderRadius: 3, background: "#22B39A" }} />
              </div>
            );
          })}
        </div>
        <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}><span>{s.days[0]?.day}</span><span>{s.days[s.days.length - 1]?.day}</span></div>
      </div>
      <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="label">By feature</div>
        {FEATURES.filter((f) => tx[f]).sort((a, b) => (tx[b] ?? 0) - (tx[a] ?? 0)).map((f) => (
          <div key={f} className="num" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 8, fontSize: 14, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
            <span style={{ fontFamily: "var(--font-sans)", fontWeight: 600 }}>{LABEL[f]}</span><span>{tx[f]} tx</span><span style={{ textAlign: "right" }}>{vol[f] ? usd(vol[f]) : "—"}</span>
          </div>
        ))}
        {txTotal === 0 && <div style={{ fontSize: 14, color: "var(--ink-2)" }}>No transactions recorded yet.</div>}
      </div>
      {(() => {
        const opens: Record<string, number> = {};
        for (const d of s.days) for (const [k, v] of Object.entries(d.opens)) opens[k] = (opens[k] ?? 0) + v;
        const rows = Object.entries(opens).sort((a, b) => b[1] - a[1]);
        return (
          <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="label">Tools opened (loan menu)</div>
            {rows.map(([k, v]) => <div key={k} className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 14, paddingTop: 6, borderTop: "1px solid var(--line)" }}><span style={{ fontFamily: "var(--font-sans)" }}>{k}</span><span>{v}</span></div>)}
            {!rows.length && <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Nothing opened yet. Tools nobody opens after a few weeks are candidates to fold away.</div>}
          </div>
        );
      })()}
      <div className="card" style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="label">Browser errors · {errs.total.toLocaleString()} in the last {Math.min(days, 14)} days</div>
        {errs.rows.map((r, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, fontSize: 13, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
            <span style={{ wordBreak: "break-word" }}><b>{r.path}</b> · {r.msg}{r.src ? <span style={{ color: "var(--muted)" }}> · {r.src}</span> : null} <span style={{ color: "var(--muted)" }}>({r.device}, last {new Date(r.last).toISOString().slice(0, 16).replace("T", " ")} UTC)</span></span>
            <span className="num">{r.count}</span>
          </div>
        ))}
        {!errs.rows.length && <div style={{ fontSize: 14, color: "var(--ink-2)" }}>No browser errors reported.</div>}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.6 }}>Counted when a transaction signed through Amphora confirms. Wallets are stored only as salted hashes. Volume is tracked for borrow, swap, leverage and hedge. Page views and visitors are in Vercel Analytics.</p>
    </div>
  );
}
