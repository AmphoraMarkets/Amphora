"use client";
import { useEffect, useState } from "react";
import type { SandboxResult } from "@/lib/sandbox";

type Opts = { aave: { lender: string; asset: string; symbol: string; lt: number; supplyUsd: number }[]; felix: { branch: string; mcr: number }[]; morpho: { id: string; name: string; lltv: number }[] };
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${Math.round(n)}`);
const pc = (n: number) => `${(n * 100).toFixed(1)}%`;

export function SandboxTool() {
  const [opts, setOpts] = useState<Opts | null>(null);
  const [pick, setPick] = useState("");
  const [value, setValue] = useState(0.7);
  const [shock, setShock] = useState(0.2);
  const [res, setRes] = useState<SandboxResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetch("/api/sandbox").then((r) => r.json()).then((o: Opts) => { setOpts(o); const a = o.aave[0]; if (a) { setPick(`aave|${a.lender}|${a.asset}`); setValue(Math.round((a.lt - 0.05) * 100) / 100); } }).catch(() => setErr("Could not load options.")); }, []);
  const [kind, x, y] = pick.split("|");
  const isMcr = kind === "felix";
  const choose = (v: string) => {
    setPick(v); setRes(null);
    const [k, a, b] = v.split("|");
    if (k === "aave") { const r = opts?.aave.find((z) => z.lender === a && z.asset === b); if (r) setValue(Math.round((r.lt - 0.05) * 100) / 100); }
    if (k === "felix") { const f = opts?.felix.find((z) => z.branch === a); setValue(Math.round(((f?.mcr || 1.1) + 0.1) * 100) / 100); }
    if (k === "morpho") { const m = opts?.morpho.find((z) => z.id === a); if (m) setValue(Math.round((m.lltv - 0.05) * 1000) / 1000); }
  };
  async function run() {
    setBusy(true); setErr(null);
    const qs = kind === "aave" ? `kind=aave&lender=${x}&asset=${y}` : kind === "felix" ? `kind=felix&branch=${x}` : `kind=morpho&market=${x}`;
    try {
      const r = await fetch(`/api/sandbox?${qs}&value=${value}&shock=${shock}`);
      const j = await r.json();
      if (!r.ok) setErr(j.error ?? "Failed"); else setRes(j);
    } catch { setErr("Network error."); } finally { setBusy(false); }
  }
  const input: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14 };
  const fmt = (v: number) => (isMcr ? `${(v * 100).toFixed(0)}% MCR (liquidates at ${pc(1 / v)} LTV)` : pc(v));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>What to change
          <select style={input} value={pick} onChange={(e) => choose(e.target.value)}>
            {opts?.aave.map((a) => <option key={`${a.lender}${a.asset}`} value={`aave|${a.lender}|${a.asset}`}>{a.lender === "hyperlend" ? "HyperLend" : "HypurrFi"} · {a.symbol} liquidation threshold (now {pc(a.lt)})</option>)}
            {opts?.felix.map((f) => <option key={f.branch} value={`felix|${f.branch}`}>Felix · {f.branch} branch minimum collateral ratio (now {Math.round(f.mcr * 100)}%)</option>)}
            {opts?.morpho.map((m) => <option key={m.id} value={`morpho|${m.id}`}>Morpho · {m.name} at another LLTV (now {pc(m.lltv)})</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Proposed value
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={isMcr ? 1.05 : 0.3} max={isMcr ? 2 : 0.95} step={0.005} value={value} onChange={(e) => setValue(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 120, textAlign: "right" }}>{fmt(value)}</b></span></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Price shock for the stress test
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.05} max={0.6} step={0.05} value={shock} onChange={(e) => setShock(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 120, textAlign: "right" }}>−{Math.round(shock * 100)}%</b></span></label>
        <button className="btn btn-dark" disabled={!pick || busy} onClick={run}>{busy ? "Replaying every position…" : "Simulate"}</button>
        {err && <div style={{ fontSize: 13, color: "var(--err-fg)" }}>{err}</div>}
      </div>
      {res && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            {[["Change", `${fmt(res.current)} → ${fmt(res.proposed)}`], ["Liquidatable at once", `${res.affected.count} loans · ${usd(res.affected.debtUsd)}`], [`Sold at −${Math.round(res.shock.drop * 100)}%`, `${usd(res.shock.soldBefore)} → ${usd(res.shock.soldAfter)}`], [`Bad debt at −${Math.round(res.shock.drop * 100)}%`, usd(res.shock.badDebt)]].map(([k, v]) => (
              <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{v}</div></div>
            ))}
          </div>
          {res.depthLine != null && !isMcr && <div className="card" style={{ fontSize: 14 }}>Amphora&apos;s depth-based line for {res.coin} is <b>{pc(res.depthLine)}</b>. The proposed {pc(res.proposed)} is {res.proposed <= res.depthLine + 0.05 ? "within it: large liquidations should clear near fair prices." : `${((res.proposed - res.depthLine) * 100).toFixed(1)} points above it: big liquidations may not clear at fair prices.`}</div>}
          {res.depthLine != null && isMcr && <div className="card" style={{ fontSize: 14 }}>Amphora&apos;s depth-based line for {res.coin} is <b>{pc(res.depthLine)}</b> LTV; the proposed MCR liquidates at {pc(1 / res.proposed)}.</div>}
          <div className="card" style={{ overflowX: "auto" }}>
            <div className="label">Collateral sold as {res.coin ?? "the collateral"} falls (current → proposed)</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 8 }}>
              <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>{["Fall", "Now", "Proposed", "vs bids within 5%"].map((h) => <th key={h} style={{ padding: 6 }}>{h}</th>)}</tr></thead>
              <tbody>{res.cascade.map((c) => <tr key={c.drop} style={{ borderTop: "1px solid var(--line)" }}><td className="num" style={{ padding: 6 }}>−{Math.round(c.drop * 100)}%</td><td className="num" style={{ padding: 6 }}>{usd(c.before)}</td><td className="num" style={{ padding: 6, fontWeight: 600 }}>{usd(c.after)}</td><td className="num" style={{ padding: 6, color: res.bidDepth5 && c.after > res.bidDepth5 ? "var(--err-fg)" : "var(--muted)" }}>{res.bidDepth5 ? `${Math.round((c.after / res.bidDepth5) * 100)}%` : "—"}</td></tr>)}</tbody>
            </table>
          </div>
          {res.affected.top.length > 0 && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div className="label">Largest loans liquidatable at once</div>
              {res.affected.top.map((t) => <div key={t.owner} className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}><span>{t.owner.startsWith("0x") ? `${t.owner.slice(0, 6)}…${t.owner.slice(-4)}` : t.owner}</span><span>{usd(t.debtUsd)} · health {t.hfBefore.toFixed(2)} → {t.hfAfter.toFixed(2)}</span></div>)}
            </div>
          )}
          <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>{res.positions} positions replayed{res.coverage < 0.999 ? ` (borrower index ${Math.round(res.coverage * 100)}% complete, so totals may be low)` : ""}. Assumes only this collateral moves and debts stay put; Aave-style liquidations close half the debt, Morpho and Felix the whole loan.</p>
        </>
      )}
    </div>
  );
}
