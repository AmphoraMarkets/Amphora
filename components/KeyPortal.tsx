"use client";
import { useState } from "react";

type Usage = Record<string, Record<string, number>>;
type Me = { id: string; label: string | null; created: number | null; revoked: number | null; usage: Usage };

export function KeyPortal() {
  const [label, setLabel] = useState("");
  const [made, setMade] = useState<{ id: string; key: string } | null>(null);
  const [key, setKey] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14, flex: 1, minWidth: 0 };
  async function create() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label }) }).then((x) => x.json()).catch(() => null);
    setBusy(false);
    if (r?.key) { setMade(r); setKey(r.key); } else setMsg(r?.error ?? "Could not create a key.");
  }
  async function load(k = key) {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/keys/me", { headers: { "x-api-key": k } });
    setBusy(false);
    if (r.ok) setMe(await r.json()); else { setMe(null); setMsg((await r.json().catch(() => ({}))).error ?? "Invalid key."); }
  }
  async function revoke(rotate: boolean) {
    setBusy(true);
    await fetch("/api/keys/me", { method: "DELETE", headers: { "x-api-key": key } });
    setBusy(false); setMe(null);
    if (rotate) { setLabel(me?.label ?? ""); await create(); } else setMsg("Key revoked. It stops working within 5 minutes.");
  }
  const days = me ? Object.entries(me.usage).sort().reverse() : [];
  const total = (d: Record<string, number>) => Object.values(d).reduce((a, n) => a + n, 0);
  const byEp = me ? Object.values(me.usage).reduce((acc, d) => { for (const [e, n] of Object.entries(d)) acc[e] = (acc[e] ?? 0) + n; return acc; }, {} as Record<string, number>) : {};
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Get a free key</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><input style={input} placeholder="What is it for? e.g. my dashboard" value={label} onChange={(e) => setLabel(e.target.value)} /><button className="btn btn-dark" disabled={busy} onClick={create}>Create key</button></div>
        {made && <div style={{ fontSize: 13, lineHeight: 1.6 }}>Your key (shown once, save it now):<br /><code className="num" style={{ overflowWrap: "anywhere", fontSize: 14 }}>{made.key}</code><br />Send it as the <code>x-api-key</code> header on any <code>/api/v1</code> call.</div>}
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Your usage</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><input style={input} placeholder="amk_…" value={key} onChange={(e) => setKey(e.target.value)} aria-label="API key" /><button className="btn btn-ghost" disabled={busy || !key} onClick={() => load()}>Check</button></div>
        {msg && <div style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</div>}
        {me && (
          <>
            <div style={{ fontSize: 14 }}><b>{me.label}</b> · created {me.created ? new Date(me.created).toISOString().slice(0, 10) : "—"}{me.revoked ? " · revoked" : ""}</div>
            {days.length === 0 ? <div style={{ fontSize: 13, color: "var(--muted)" }}>No calls recorded yet (counts are saved in batches, a minute or so behind).</div> : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
                <div>{days.slice(0, 14).map(([d, eps]) => <div key={d} className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}><span>{d}</span><b>{total(eps).toLocaleString("en-US")}</b></div>)}</div>
                <div>{Object.entries(byEp).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([e, n]) => <div key={e} className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}><span>/{e}</span><span>{n.toLocaleString("en-US")}</span></div>)}</div>
              </div>
            )}
            {!me.revoked && <div style={{ display: "flex", gap: 8 }}><button className="btn btn-ghost" disabled={busy} onClick={() => revoke(true)}>Rotate</button><button className="btn btn-ghost" disabled={busy} onClick={() => revoke(false)}>Revoke</button></div>}
          </>
        )}
      </div>
    </div>
  );
}
