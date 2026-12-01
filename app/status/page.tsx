import type { Metadata } from "next";
import Link from "next/link";
import StatusSubscribe from "@/components/app/StatusSubscribe";
import { currentNotice } from "@/lib/notice";
import { overall, runChecks, statusHistory, uptime, type Check, type Level } from "@/lib/status";

export const revalidate = 60;
// Data loaders fetch with cache: "no-store" (keepers need fresh reads); here the page-level revalidate decides instead,
// so the page is served from the CDN rather than rendered on every visit.
export const fetchCache = "force-cache";
export const dynamic = "force-static";
export const maxDuration = 30;

export const metadata: Metadata = {
  title: "Amphora status",
  description: "Live status of everything Amphora depends on: HyperEVM and Elysium RPCs, Hyperliquid, lender reads, Morpho, KyberSwap, Pendle and Amphora's own scheduled jobs.",
  alternates: { canonical: "/status", types: { "application/rss+xml": "/status/rss.xml" } }
};

const PILL: Record<Level, [string, string]> = { ok: ["pill-deep", "Operational"], degraded: ["pill-thin", "Degraded"], down: ["pill-none", "Down"], off: ["pill-mod", "Not live"] };
const HEAD: Record<Level, string> = { ok: "All systems operational", degraded: "Some systems are degraded", down: "Part of Amphora is down", off: "Status unknown" };
const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const mins = (a: number, b: number) => { const m = Math.round((b - a) / 60000); return m < 90 ? `${m} min` : `${(m / 60).toFixed(1)} h`; };

export default async function Status() {
  const [checks, inc, up, notice] = await Promise.all([runChecks(), statusHistory(), uptime().catch(() => []), currentNotice().catch(() => null)]);
  const all = overall(checks);
  const groups = ["Chains", "Data", "Routing", "Jobs", "Keepers", "Contracts"] as Check["group"][];
  const card: React.CSSProperties = { padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 };
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div className="label">Live · checked every minute</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>{HEAD[all]}</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Amphora reads chains and partner APIs directly. If one of them is slow or down, the matching part of the app shows stale or missing numbers; your funds stay in the protocols themselves either way.</p>
      </div>
      <div className="card" style={card}><StatusSubscribe /></div>
      {inc.open.length > 0 && (
        <div className="card" style={{ ...card, background: "var(--err-bg)" }}>
          <div className="label">Ongoing</div>
          {inc.open.map((i) => <div key={i.id} style={{ fontSize: 14 }}><b>{i.name}</b> down since {when(i.from)} · {i.detail}</div>)}
        </div>
      )}
      {notice && (
        <div className="card" role="status" style={{ ...card, background: notice.level === "down" ? "var(--err-bg)" : notice.level === "warn" ? "var(--warn-bg)" : "var(--surface-2)", color: notice.level === "down" ? "var(--err-fg)" : notice.level === "warn" ? "var(--warn-fg)" : "var(--ink)" }}>
          <div className="label" style={{ color: "inherit" }}>{notice.auto ? "Automatic notice" : "From the team"} · {new Date(notice.at).toISOString().slice(0, 16).replace("T", " ")} UTC</div>
          <div style={{ fontSize: 16, lineHeight: 1.5 }}>{notice.text}</div>
          {notice.until && <div style={{ fontSize: 13, opacity: 0.85 }}>Until {new Date(notice.until).toISOString().slice(0, 16).replace("T", " ")} UTC</div>}
        </div>
      )}
      {up.some((r) => r.pct != null) && (
        <div className="card" style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><div className="label">Last 90 days</div><span style={{ fontSize: 12, color: "var(--muted)" }}>UTC days · share of checks up</span></div>
          {up.map((r) => (
            <div key={r.group} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span style={{ fontWeight: 600 }}>{r.group}</span><span className="num" style={{ color: "var(--ink-2)" }}>{r.pct == null ? "no data yet" : `${(r.pct * 100).toFixed(2)}%`}</span></div>
              <div role="img" aria-label={`${r.group}: ${r.days.filter((d) => d.level === "down").length} days with downtime in the last 90`} style={{ display: "flex", gap: 1.5, height: 26 }}>
                {r.days.map((d) => (
                  <span key={d.day} title={`${d.day}: ${d.up == null ? "no data" : `${(d.up * 100).toFixed(2)}% up`}`} style={{ flex: 1, borderRadius: 2, background: d.level === "none" ? "var(--line-2)" : d.level === "down" ? "#E0795F" : d.level === "degraded" ? "#F2C46B" : "#22B39A" }} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {groups.map((g) => (
        <div key={g} className="card" style={card}>
          <div className="label">{g}</div>
          {checks.filter((c) => c.group === g).map((c) => (
            <div key={c.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", alignItems: "center" }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{c.name}</span>
              <span className={`pill ${PILL[c.status][0]}`}>{PILL[c.status][1]}</span>
              <span className="num" style={{ fontSize: 13, color: "var(--muted)", gridColumn: "1 / -1" }}>{c.detail}{c.ms != null ? ` · ${c.ms} ms` : ""}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="card" style={card}>
        <div className="label">Recent incidents</div>
        {inc.history.length === 0 ? <span style={{ fontSize: 14, color: "var(--muted)" }}>None recorded.</span> :
          inc.history.slice(0, 15).map((i) => <div key={`${i.id}-${i.from}`} className="num" style={{ fontSize: 13 }}><b>{i.name}</b> · {when(i.from)} · {mins(i.from, i.to!)} · {i.detail}</div>)}
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Machine-readable: <a href="/api/status">/api/status</a> · <a href="/status/rss.xml">Incidents RSS</a> · <Link prefetch={false} href="/app">Open the app</Link> · <Link href="/help">Help</Link></p>
    </main>
  );
}
