import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { oracleIncidents, readOracles, type OracleRow } from "@/lib/oracles";
import { EXPLORER } from "@/lib/chains";

export const revalidate = 120;
// Data loaders fetch with cache: "no-store" (keepers need fresh reads); here the page-level revalidate decides instead,
// so the page is served from the CDN rather than rendered on every visit.
export const fetchCache = "force-cache";
export const dynamic = "force-static";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Oracle monitor",
  description: "The prices HyperLend, HypurrFi, Felix and Morpho markets use for liquidations on HyperEVM, next to Hyperliquid's market price, with how long ago each last updated.",
  alternates: { canonical: "/oracles" }
};

const PILL = { ok: ["pill-deep", "In line"], watch: ["pill-thin", "Watch"], bad: ["pill-none", "Off"] } as const;
const age = (s: number | null) => (s == null ? "—" : s < 120 ? `${s}s` : s < 7200 ? `${Math.round(s / 60)} min` : s < 172800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`);
const money = (n: number) => (n >= 1000 ? `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : n >= 10 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`);

export default async function Oracles() {
  let rows: OracleRow[] = [];
  try { rows = await readOracles(); } catch { /* shown as empty below */ }
  const inc = await oracleIncidents().catch(() => ({ open: [], history: [] }));
  const counts = { ok: rows.filter((r) => r.status === "ok").length, watch: rows.filter((r) => r.status === "watch").length, bad: rows.filter((r) => r.status === "bad").length };
  const groups = ["HyperLend", "HypurrFi", "Felix", "Morpho"];
  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 16 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="or" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Oracle monitor · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>The prices that decide liquidations.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          A lender liquidates on its oracle&apos;s price, not the market&apos;s. Amphora reads every oracle every few minutes and puts it next to Hyperliquid&apos;s mid price.
          &ldquo;Off&rdquo; means more than 3% away, or a volatile asset not updated for two days. Some oracles are pull-based and update only when someone pushes a price, so age alone is a reason to look, not proof of a fault.
        </p>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <span className="pill pill-deep">{counts.ok} in line</span><span className="pill pill-thin">{counts.watch} to watch</span><span className="pill pill-none">{counts.bad} off</span>
      </div>
      {inc.open.length > 0 && (
        <div className="card" style={{ background: "var(--err-bg)", display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="label">Open incidents</div>
          {inc.open.map((i) => <div key={i.id} style={{ fontSize: 14 }}><b>{i.protocol} · {i.market ?? i.asset}</b> since {new Date(i.from).toISOString().slice(0, 16).replace("T", " ")} UTC</div>)}
        </div>
      )}
      {rows.length === 0 && <div className="card" style={{ fontSize: 14 }}>Oracle reads are temporarily unavailable.</div>}
      {groups.map((g) => {
        const list = rows.filter((r) => r.protocol === g);
        if (!list.length) return null;
        return (
          <div key={g} className="card" style={{ padding: "14px 18px", overflowX: "auto" }}>
            <div className="label" style={{ display: "flex", alignItems: "center", gap: 8 }}><Logo name={g} size={20} />{g}</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 620, marginTop: 8 }}>
              <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{[g === "Morpho" ? "Market" : "Asset", "Oracle price", "Hyperliquid", "Gap", "Last update", "Status"].map((h) => <th key={h} style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
              <tbody>{list.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                  <td style={{ padding: 8, fontWeight: 600 }}><a href={`${EXPLORER}/address/${r.oracle}`} target="_blank" rel="noopener" title={r.source}>{r.market ?? r.asset}</a></td>
                  <td className="num" style={{ padding: 8 }}>{money(r.priceUsd)}</td>
                  <td className="num" style={{ padding: 8 }}>{r.refUsd ? money(r.refUsd) : "—"}</td>
                  <td className="num" style={{ padding: 8, color: r.deviation != null && Math.abs(r.deviation) >= 0.03 ? "var(--err-fg)" : undefined }}>{r.deviation != null ? `${r.deviation >= 0 ? "+" : ""}${(r.deviation * 100).toFixed(2)}%` : "—"}</td>
                  <td className="num" style={{ padding: 8 }}>{age(r.ageSec)}</td>
                  <td style={{ padding: 8 }}><span className={`pill ${PILL[r.status][0]}`}>{PILL[r.status][1]}</span></td>
                </tr>))}</tbody>
            </table>
          </div>
        );
      })}
      {inc.history.length > 0 && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="label">Past incidents</div>
          {inc.history.slice(0, 15).map((i) => <div key={`${i.id}-${i.from}`} className="num" style={{ fontSize: 13 }}>{i.protocol} · {i.market ?? i.asset} · {new Date(i.from).toISOString().slice(0, 10)} · {Math.round(((i.to ?? i.from) - i.from) / 60000)} min</div>)}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Liquid-staking tokens and other assets without a Hyperliquid market show age only. Machine-readable: <a href="/api/v1/oracles">/api/v1/oracles</a> · <Link href="/lenders">Lender X-ray</Link> · <Link href="/changes">Parameter changes</Link></p>
    </main>
  );
}
