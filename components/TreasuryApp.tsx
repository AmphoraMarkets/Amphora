"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Policy, Report } from "@/lib/treasury";
import { downloadCsv } from "@/lib/csv";

type T = { id: string; name: string; wallets: string[]; policy: Policy; created: number; devices: number };
const STORE = "amphora-treasuries";
const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`);
const saved = (): Record<string, { token: string; name: string }> => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } };
const remember = (id: string, token: string, name: string) => { try { localStorage.setItem(STORE, JSON.stringify({ ...saved(), [id]: { token, name } })); } catch { /* private mode */ } };
const TONE: Record<string, [string, string]> = { A: ["var(--ok-bg)", "var(--ok-fg)"], B: ["#e4eefc", "#1d4fa8"], C: ["var(--warn-bg)", "var(--warn-fg)"], D: ["var(--err-bg)", "var(--err-fg)"] };

function PolicyFields({ p, set }: { p: Policy; set: (p: Policy) => void }) {
  const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, fontSize: 14 };
  const inp: React.CSSProperties = { width: 90, padding: "8px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <label style={row}>Max share in one lender, market or vault (%)<input style={inp} type="number" min={5} max={100} value={Math.round(p.maxLenderShare * 100)} onChange={(e) => set({ ...p, maxLenderShare: Number(e.target.value) / 100 })} /></label>
      <label style={row}>Minimum safety grade<select style={inp} value={p.minGrade} onChange={(e) => set({ ...p, minGrade: e.target.value as Policy["minGrade"] })}>{["A", "B", "C", "D"].map((g) => <option key={g}>{g}</option>)}</select></label>
      <label style={row}>Minimum loan health<input style={inp} type="number" step={0.05} min={1.05} max={5} value={p.minHealth} onChange={(e) => set({ ...p, minHealth: Number(e.target.value) })} /></label>
      <label style={row}>Minimum withdrawable share of a vault (%)<input style={inp} type="number" min={0} max={100} value={Math.round(p.minWithdrawable * 100)} onChange={(e) => set({ ...p, minWithdrawable: Number(e.target.value) / 100 })} /></label>
    </div>
  );
}

export function TreasuryApp() {
  const [id, setId] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [t, setT] = useState<T | null>(null);
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [wallets, setWallets] = useState("");
  const [policy, setPolicy] = useState<Policy>({ maxLenderShare: 0.3, minGrade: "B", minHealth: 1.5, minWithdrawable: 0.1 });
  const [mine, setMine] = useState<Record<string, { token: string; name: string }>>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setMine(saved());
    const q = new URLSearchParams(window.location.search).get("id");
    const h = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (q) { setId(q); const tk = h ?? saved()[q]?.token ?? ""; setToken(tk); if (tk) void load(q, tk); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load(i: string, tk: string) {
    setBusy(true); setErr(null);
    const res = await fetch(`/api/treasury/${i}`, { headers: { "x-treasury-token": tk } });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(j.error ?? "Could not open."); return; }
    setT(j.treasury); setR(j.report); setPolicy(j.treasury.policy); setName(j.treasury.name); setWallets(j.treasury.wallets.join("\n"));
    remember(i, tk, j.treasury.name);
    history.replaceState(null, "", `/treasury?id=${i}`);
  }
  async function create() {
    setBusy(true); setErr(null);
    const res = await fetch("/api/treasury", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, wallets: wallets.split(/[\s,]+/).filter(Boolean), policy }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(j.error ?? "Could not create."); return; }
    setId(j.id); setToken(j.token); remember(j.id, j.token, name || "Treasury");
    setMsg(`Created. Your access token: ${j.token} — save it to open this treasury on another device or share with your team.`);
    await load(j.id, j.token);
  }
  async function saveChanges() {
    if (!id) return;
    setBusy(true);
    const res = await fetch(`/api/treasury/${id}`, { method: "PUT", headers: { "content-type": "application/json", "x-treasury-token": token }, body: JSON.stringify({ name, wallets: wallets.split(/[\s,]+/).filter(Boolean), policy }) });
    setBusy(false);
    if (!res.ok) { setErr((await res.json().catch(() => ({}))).error ?? "Could not save."); return; }
    await load(id, token);
  }
  async function alerts() {
    try {
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site.");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) }));
      const res = await fetch(`/api/treasury/${id}/push`, { method: "POST", headers: { "content-type": "application/json", "x-treasury-token": token }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      setMsg(res.ok ? "This device now gets a push when the policy is breached (checked every 30 minutes)." : "Could not turn alerts on.");
      if (res.ok && id) await load(id, token);
    } catch (e) { setMsg(String((e as Error).message)); }
  }
  function exportCsv() {
    if (!r || !t) return;
    downloadCsv(`${t.name.replace(/\W+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`, [["wallet", "where", "kind", "usd", "health", "grade", "withdrawable"], ...r.exposures.map((e) => [e.wallet, e.where, e.kind, Math.round(e.usd), e.health ?? "", e.grade ?? "", e.withdrawable ?? ""])]);
  }

  const inp: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14, width: "100%" };
  if (!id) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {Object.keys(mine).length > 0 && <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}><div className="label">Your treasuries on this device</div>{Object.entries(mine).map(([k, v]) => <a key={k} href={`/treasury?id=${k}`} style={{ fontSize: 14 }}>{v.name}</a>)}</div>}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">New treasury</div>
        <input style={inp} placeholder="Name, e.g. Our DAO treasury" value={name} onChange={(e) => setName(e.target.value)} />
        <textarea style={{ ...inp, minHeight: 100, fontFamily: "inherit" }} placeholder="Wallet addresses, one per line (up to 20)" value={wallets} onChange={(e) => setWallets(e.target.value)} />
        <div className="label">Policy</div>
        <PolicyFields p={policy} set={setPolicy} />
        {err && <div style={{ fontSize: 13, color: "var(--err-fg)" }}>{err}</div>}
        <button className="btn btn-dark" disabled={busy} onClick={create}>{busy ? "Creating…" : "Create treasury"}</button>
      </div>
    </div>
  );
  if (!t) return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="label">Open treasury</div>
      <input style={inp} placeholder="Access token (trtok_…)" value={token} onChange={(e) => setToken(e.target.value)} />
      {err && <div style={{ fontSize: 13, color: "var(--err-fg)" }}>{err}</div>}
      <button className="btn btn-dark" disabled={busy || !token} onClick={() => load(id, token)}>{busy ? "Opening…" : "Open"}</button>
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {msg && <div className="card" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{msg}</div>}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 className="serif" style={{ margin: 0, fontSize: 32 }}>{t.name}</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} className="no-print">
          <button className="btn btn-ghost" onClick={exportCsv}>CSV</button>
          <button className="btn btn-ghost" onClick={() => window.print()}>Print / PDF</button>
          <button className="btn btn-dark" onClick={alerts}>{t.devices ? `Alerts on (${t.devices})` : "Turn on alerts"}</button>
        </div>
      </div>
      {r && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            {[["Placed", usd(r.totalUsd)], ["Borrowed", usd(r.debtUsd)], ["Net", usd(r.netUsd)], ["Lowest health", r.minHealth == null ? "—" : r.minHealth.toFixed(2)], ["Policy breaches", String(r.breaches.length)]].map(([k, v]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 19, fontWeight: 600, color: k === "Policy breaches" && r.breaches.length ? "var(--err-fg)" : undefined }}>{v}</div></div>)}
          </div>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="label">Policy check</div>
            {r.breaches.length === 0 ? <span style={{ fontSize: 14, color: "var(--ok-fg)" }}>Everything is within policy.</span> : r.breaches.map((b) => <div key={b.key} style={{ display: "flex", gap: 10, fontSize: 14 }}><span className="pill pill-thin" style={{ flexShrink: 0 }}>{b.rule}</span>{b.text}</div>)}
          </div>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="label">Where the money is</div>
            {r.byPlace.map((p) => (
              <div key={p.key} style={{ display: "grid", gridTemplateColumns: "26px 1fr 90px 60px", gap: 10, alignItems: "center", fontSize: 14 }}>
                {p.grade ? <span className="num" style={{ display: "inline-grid", placeItems: "center", height: 24, borderRadius: 7, fontWeight: 700, fontSize: 12, background: TONE[p.grade][0], color: TONE[p.grade][1] }}>{p.grade}</span> : <span />}
                <span>{p.where}<div className="bar-track" style={{ height: 6, marginTop: 4 }}><div style={{ height: 6, borderRadius: 3, width: `${Math.min(100, p.share * 100)}%`, background: p.share > t.policy.maxLenderShare ? "#E0704F" : "#22B39A" }} /></div></span>
                <span className="num" style={{ textAlign: "right" }}>{usd(p.usd)}</span>
                <span className="num" style={{ textAlign: "right", color: "var(--muted)" }}>{(p.share * 100).toFixed(0)}%</span>
              </div>
            ))}
            {r.byPlace.length === 0 && <span style={{ fontSize: 14, color: "var(--muted)" }}>No positions found on HyperLend, HypurrFi, Felix or Morpho for these wallets.</span>}
          </div>
        </>
      )}
      <details className="card no-print">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Edit wallets and policy</summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
          <input style={inp} value={name} onChange={(e) => setName(e.target.value)} />
          <textarea style={{ ...inp, minHeight: 100, fontFamily: "inherit" }} value={wallets} onChange={(e) => setWallets(e.target.value)} />
          <PolicyFields p={policy} set={setPolicy} />
          <button className="btn btn-dark" disabled={busy} onClick={saveChanges}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </details>
      <p className="no-print" style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Share with your team: <code>/treasury?id={t.id}</code> plus the access token. <Link href="/treasury">All treasuries</Link></p>
    </div>
  );
}
