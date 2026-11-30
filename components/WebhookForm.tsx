"use client";
import { useState } from "react";

const EVENTS: [string, string][] = [["position.health", "Wallet health"], ["liquidation", "Liquidations"], ["oracle.alert", "Oracle alerts"], ["param.change", "Parameter changes"], ["status.incident", "Amphora incidents"], ["risk.system", "System risk"]];
type Created = { hook: { id: string }; token: string; signingSecret: string };

export function WebhookForm() {
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["liquidation"]);
  const [wallet, setWallet] = useState("");
  const [hf, setHf] = useState("1.2");
  const [minUsd, setMinUsd] = useState("10000");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<Created | null>(null);
  const [ping, setPing] = useState<string | null>(null);
  const toggle = (e: string) => setEvents((x) => (x.includes(e) ? x.filter((y) => y !== e) : [...x, e]));
  const create = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/webhooks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, events, wallet: wallet || undefined, hf: Number(hf), minUsd: Number(minUsd) }) });
      const j = await r.json();
      if (!r.ok) setErr(j.error ?? "Could not create the webhook."); else setMade(j);
    } catch { setErr("Network error."); } finally { setBusy(false); }
  };
  const test = async () => {
    if (!made) return;
    setPing("Sending…");
    const r = await fetch(`/api/webhooks/${made.hook.id}/test`, { method: "POST", headers: { authorization: `Bearer ${made.token}` } }).then((x) => x.json()).catch(() => null);
    setPing(r ? (r.delivered ? `Delivered (HTTP ${r.status}).` : `Your endpoint answered HTTP ${r.status || "no response"}.`) : "Failed.");
  };
  const input: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14, width: "100%" };
  if (made) return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="label">Webhook created · save these now, they are shown once</div>
      {[["Webhook id", made.hook.id], ["Token (manage, test, delete)", made.token], ["Signing secret (verify deliveries)", made.signingSecret]].map(([k, v]) => (
        <div key={k}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><code className="num" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{v}</code></div>
      ))}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><button className="btn" onClick={test}>Send a test event</button>{ping && <span style={{ fontSize: 13 }}>{ping}</span>}</div>
    </div>
  );
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="label">Create a webhook</div>
      <input style={input} placeholder="https://your-app.com/amphora" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Endpoint URL" />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {EVENTS.map(([k, l]) => <button key={k} type="button" onClick={() => toggle(k)} className={`pill ${events.includes(k) ? "pill-deep" : ""}`} style={{ cursor: "pointer", border: "1px solid var(--line)" }} aria-pressed={events.includes(k)}>{l}</button>)}
      </div>
      {events.includes("position.health") && <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 8 }}><input style={input} placeholder="Wallet 0x…" value={wallet} onChange={(e) => setWallet(e.target.value)} aria-label="Wallet" /><input style={input} value={hf} onChange={(e) => setHf(e.target.value)} aria-label="Health factor" /></div>}
      {events.includes("liquidation") && <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>Minimum size (USD) <input style={{ ...input, width: 140 }} value={minUsd} onChange={(e) => setMinUsd(e.target.value)} /></label>}
      {err && <div style={{ fontSize: 13, color: "var(--err-fg)" }}>{err}</div>}
      <button className="btn btn-dark" disabled={busy || !url || !events.length} onClick={create}>{busy ? "Creating…" : "Create webhook"}</button>
    </div>
  );
}
