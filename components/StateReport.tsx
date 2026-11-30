import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import type { Week } from "@/lib/weekly";

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${Math.round(n)}`);
const TONE: Record<string, [string, string]> = { A: ["var(--ok-bg)", "var(--ok-fg)"], B: ["#e4eefc", "#1d4fa8"], C: ["var(--warn-bg)", "var(--warn-fg)"], D: ["var(--err-bg)", "var(--err-fg)"] };
const Badge = ({ g }: { g: string }) => <span className="num" style={{ display: "inline-grid", placeItems: "center", width: 26, height: 26, borderRadius: 8, background: TONE[g]?.[0], color: TONE[g]?.[1], fontWeight: 700, fontSize: 14 }}>{g}</span>;

export function StateReport({ week: w, prev, live, ids }: { week: Week; prev: Week | null; live: boolean; ids: string[] }) {
  const before = new Map((prev?.grades ?? []).map((g) => [g.key, g]));
  const moves = w.grades.filter((g) => before.get(g.key) && before.get(g.key)!.grade !== g.grade).sort((a, b) => b.sizeUsd - a.sizeUsd);
  const lenders = w.grades.filter((g) => g.kind === "lender").sort((a, b) => b.sizeUsd - a.sizeUsd);
  const big = w.grades.filter((g) => g.kind !== "lender").sort((a, b) => b.sizeUsd - a.sizeUsd).slice(0, 8);
  const card: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };
  const date = new Date(w.at).toISOString().slice(0, 10);
  const head = [
    ["Bad debt", usd(w.badDebt.total), prev ? `${w.badDebt.total >= prev.badDebt.total ? "+" : "−"}${usd(Math.abs(w.badDebt.total - prev.badDebt.total))} vs last week` : ""],
    ["Oracles off", `${w.oracles.off} of ${w.oracles.total}`, `${w.oracles.incidents} incidents this week`],
    ["Risk changes", String(w.params.risk), `${w.params.total} parameter changes`],
    ["Cheapest USDC on HYPE", w.rates.borrowUsdc ? `${w.rates.borrowUsdc.apy.toFixed(2)}%` : "—", w.rates.borrowUsdc?.name ?? ""]
  ];
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="st" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">State of HyperEVM Credit · {w.id} · {live ? "live, freezes Monday" : `published ${date}`}</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>The week in lending risk.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Every Monday Amphora freezes its risk data for the lenders on HyperEVM: safety grades, bad debt, how close a liquidation cascade is, oracle health and the settings lenders changed.</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
        {head.map(([k, v, s]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{v}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{s}</div></div>)}
      </div>
      <div className="card" style={card}>
        <div className="label">Grade moves{prev ? ` since ${prev.id}` : ""}</div>
        {!prev ? <span style={{ fontSize: 14, color: "var(--muted)" }}>First issue: moves appear from next week.</span> : moves.length === 0 ? <span style={{ fontSize: 14, color: "var(--ink-2)" }}>No grade changed.</span> :
          moves.slice(0, 10).map((g) => <div key={g.key} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}><Badge g={before.get(g.key)!.grade} /><span aria-hidden>→</span><Badge g={g.grade} /><span style={{ fontWeight: 600 }}>{g.name}</span><span style={{ color: "var(--muted)" }}>{usd(g.sizeUsd)}</span></div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
        <div className="card" style={card}>
          <div className="label">Lenders</div>
          {lenders.map((g) => <div key={g.key} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}><Badge g={g.grade} /><Logo name={g.name} size={20} /><span style={{ flex: 1, fontWeight: 600 }}>{g.name}</span><span className="num" style={{ color: "var(--muted)" }}>{usd(g.sizeUsd)}</span></div>)}
          <div className="label" style={{ marginTop: 6 }}>Largest markets and vaults</div>
          {big.map((g) => <div key={g.key} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}><Badge g={g.grade} /><span style={{ flex: 1 }}>{g.name}</span><span className="num" style={{ color: "var(--muted)" }}>{usd(g.sizeUsd)}</span></div>)}
        </div>
        <div className="card" style={card}>
          <div className="label">Liquidation cascade</div>
          {w.cascade.map((c) => <div key={c.coin} style={{ fontSize: 14, lineHeight: 1.5 }}><b>{c.coin}</b> at ${c.mid.toLocaleString("en-US", { maximumFractionDigits: 2 })}: a 20% fall sells {usd(c.at20)} of collateral vs {usd(c.bid5)} of bids within 5%.{c.overAt != null ? <> Selling outruns the book from <b style={{ color: c.overAt <= 0.15 ? "var(--err-fg)" : undefined }}>−{Math.round(c.overAt * 100)}%</b>.</> : " The book absorbs every step to −50%."}</div>)}
          <div className="label" style={{ marginTop: 6 }}>Oracles off market</div>
          <span style={{ fontSize: 14 }}>{w.oracles.offList.length ? w.oracles.offList.join(", ") : "None."}</span>
          <div className="label" style={{ marginTop: 6 }}>Rates</div>
          <span style={{ fontSize: 14 }}>Borrow USDC on HYPE: {w.rates.borrowUsdc ? `${w.rates.borrowUsdc.apy.toFixed(2)}% on ${w.rates.borrowUsdc.name}` : "—"} · Lend USDC: {w.rates.supplyUsdc ? `${w.rates.supplyUsdc.apy.toFixed(2)}% on ${w.rates.supplyUsdc.name}` : "—"}</span>
        </div>
      </div>
      {w.params.top.length > 0 && (
        <div className="card" style={card}>
          <div className="label">Settings lenders changed this week</div>
          {w.params.top.map((e, i) => <div key={i} style={{ fontSize: 13 }}><b>{e.protocol}</b> {e.subject}: {e.field} {e.from} → {e.to}</div>)}
          <Link href="/changes" style={{ fontSize: 13 }}>All changes →</Link>
        </div>
      )}
      {ids.length > 0 && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Past issues: {ids.slice(0, 12).map((id, i) => <span key={id}>{i ? " · " : ""}<Link href={`/state/${id}`}>{id}</Link></span>)}</p>}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/grades">Grades</Link> · <Link href="/liquidation-map">Liquidation map</Link> · <Link href="/bad-debt">Bad debt</Link> · <Link href="/oracles">Oracles</Link> · Data, not advice.</p>
    </main>
  );
}
