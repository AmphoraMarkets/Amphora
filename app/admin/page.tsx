"use client";
import { useEffect, useState } from "react";

type Pause = { paused: boolean; reason?: string; maxUsd?: number | null; canary?: string[] | null };
type Notice = { text: string; level: "info" | "warn" | "down"; link?: string; until?: number; auto?: boolean } | null;
const KEY = "amphora-admin";

/**
 * Launch-day controls in one place: emergency stop for the keepers, the per-position limit, the early-access wallet
 * list, the site announcement and accepting a planned role change. Uses ADMIN_SECRET; kept only in this tab.
 */
export default function Admin() {
  const [secret, setSecret] = useState("");
  const [authed, setAuthed] = useState(false);
  const [pause, setPause] = useState<Pause | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [max, setMax] = useState("");
  const [canary, setCanary] = useState("");
  const [nText, setNText] = useState("");
  const [nLevel, setNLevel] = useState<"info" | "warn" | "down">("info");
  const [nHours, setNHours] = useState("6");

  const call = async (path: string, method = "GET", body?: unknown) => {
    const r = await fetch(path, { method, headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { setAuthed(false); throw new Error("Wrong secret"); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `Failed (${r.status})`);
    return j;
  };
  const load = async () => {
    const [p, n] = await Promise.all([call("/api/admin/keepers"), call("/api/admin/notice")]);
    setPause(p); setNotice(n.notice); setAuthed(true);
    setMax(p.maxUsd ? String(p.maxUsd) : ""); setCanary((p.canary ?? []).join("\n"));
  };
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); setMsg({ ok: true, text: done }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  // Only a secret saved earlier in this tab signs in by itself; typing never fires requests.
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => { try { const s = sessionStorage.getItem(KEY); if (s) { setSecret(s); setSaved(s); } } catch {} }, []);
  useEffect(() => { if (saved) load().catch(() => {}); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const card: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };
  const input: React.CSSProperties = { minHeight: 46, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 12px", background: "var(--surface)", color: "var(--ink)", fontSize: 16, width: "100%" };

  if (!authed) return (
    <main style={{ maxWidth: 440, margin: "0 auto", padding: "60px 20px" }}>
      <div className="label">Admin</div>
      <h1 className="serif" style={{ margin: "6px 0 16px", fontSize: 44 }}>Sign in.</h1>
      <form onSubmit={(e) => { e.preventDefault(); try { sessionStorage.setItem(KEY, secret); } catch {} act(load, "Signed in"); }} style={card}>
        <label htmlFor="secret" style={{ fontSize: 14, color: "var(--ink-2)" }}>ADMIN_SECRET</label>
        <input id="secret" type="password" autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value)} style={input} />
        <button className="btn btn-dark" disabled={!secret || busy} style={{ minHeight: 48 }}>{busy ? "Checking…" : "Continue"}</button>
        {msg && !msg.ok && <p role="alert" style={{ margin: 0, color: "var(--err-fg)" }}>{msg.text}</p>}
      </form>
    </main>
  );

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "32px 20px 100px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div><div className="label">Admin</div><h1 className="serif" style={{ margin: "4px 0 0", fontSize: 40 }}>Controls.</h1></div>
        <button onClick={() => { try { sessionStorage.removeItem(KEY); } catch {} setSecret(""); setAuthed(false); }} className="btn btn-ghost" style={{ minHeight: 40 }}>Sign out</button>
      </div>
      {msg && <div role="status" className="card" style={{ background: msg.ok ? "var(--ok-bg, var(--surface-2))" : "var(--err-bg)", color: msg.ok ? "var(--ink)" : "var(--err-fg)" }}>{msg.text}</div>}

      <section className="card" style={card}>
        <div className="label">Keepers</div>
        <div style={{ fontSize: 22, fontWeight: 700, color: pause?.paused ? "var(--err-fg)" : "var(--ok-fg)" }}>{pause?.paused ? `Paused${pause.reason ? `: ${pause.reason}` : ""}` : "Running"}</div>
        {!pause?.paused && <input aria-label="Reason (shown in the site banner)" placeholder="Reason, shown in the site banner" value={reason} onChange={(e) => setReason(e.target.value)} style={input} />}
        <button disabled={busy} onClick={() => { if (pause?.paused || confirm("Pause every keeper now? Guards and automations stop until you resume.")) act(() => call("/api/admin/keepers", "POST", { paused: !pause?.paused, reason: pause?.paused ? "" : reason }), pause?.paused ? "Keepers resumed" : "Keepers paused"); }}
          className="btn" style={{ minHeight: 52, fontSize: 16, background: pause?.paused ? "var(--navy)" : "#C2412D", color: "#fff", border: 0 }}>{pause?.paused ? "Resume keepers" : "Pause all keepers"}</button>
      </section>

      <section className="card" style={card}>
        <div className="label">Launch limit per position (USD)</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input inputMode="numeric" aria-label="Limit in USD" placeholder="No limit" value={max} onChange={(e) => setMax(e.target.value.replace(/[^0-9]/g, ""))} style={input} className="num" />
          <button disabled={busy} onClick={() => act(() => call("/api/admin/keepers", "POST", { maxUsd: max ? Number(max) : null }), max ? `Limit set to $${Number(max).toLocaleString()}` : "Limit removed")} className="btn btn-dark" style={{ minHeight: 46 }}>Save</button>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Keepers skip positions above this size. Empty means no limit.</p>
      </section>

      <section className="card" style={card}>
        <div className="label">Early access wallets (canary)</div>
        <textarea aria-label="Wallet addresses, one per line" rows={4} value={canary} onChange={(e) => setCanary(e.target.value)} placeholder="0x… one per line; empty means open to everyone" className="num" style={{ ...input, padding: 10, minHeight: 100, fontSize: 14 }} />
        <button disabled={busy} onClick={() => { const list = canary.split(/[\s,]+/).filter(Boolean); act(() => call("/api/admin/keepers", "POST", { canary: list.length ? list : null }), list.length ? `${list.length} wallets in early access` : "Open to everyone"); }} className="btn btn-dark" style={{ minHeight: 46 }}>Save list</button>
      </section>

      <section className="card" style={card}>
        <div className="label">Site announcement</div>
        {notice ? <div style={{ fontSize: 15, lineHeight: 1.5 }}><b>{notice.level}</b>{notice.auto ? " (automatic)" : ""}: {notice.text}{notice.until ? ` · until ${new Date(notice.until).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}</div> : <div style={{ fontSize: 15, color: "var(--muted)" }}>None</div>}
        <textarea aria-label="Announcement text" rows={2} maxLength={240} value={nText} onChange={(e) => setNText(e.target.value)} placeholder="Scheduled maintenance 14:00–14:30 UTC" style={{ ...input, padding: 10, minHeight: 70 }} />
        <div style={{ display: "flex", gap: 8 }}>
          <select aria-label="Level" value={nLevel} onChange={(e) => setNLevel(e.target.value as typeof nLevel)} style={input}><option value="info">Info</option><option value="warn">Warning</option><option value="down">Outage</option></select>
          <input aria-label="Hours until it expires" inputMode="numeric" value={nHours} onChange={(e) => setNHours(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Hours" style={{ ...input, maxWidth: 110 }} />
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button disabled={busy || !nText.trim()} onClick={() => act(() => call("/api/admin/notice", "POST", { text: nText.trim(), level: nLevel, link: "/status", hours: nHours ? Number(nHours) : undefined }), "Announcement posted")} className="btn btn-dark" style={{ minHeight: 46, flexGrow: 1 }}>Post</button>
          {notice && !notice.auto && <button disabled={busy} onClick={() => act(() => call("/api/admin/notice", "DELETE"), "Announcement removed")} className="btn btn-ghost" style={{ minHeight: 46 }}>Remove</button>}
        </div>
      </section>

      <section className="card" style={card}>
        <div className="label">Contract roles</div>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-2)" }}>After a planned owner or keeper change (for example the Safe hand-over), accept the new roles as the baseline so the role watcher on /status stops flagging them.</p>
        <button disabled={busy} onClick={() => { if (confirm("Accept the current on-chain owners and keepers as correct?")) act(() => call("/api/admin/keepers", "POST", { acceptRoles: true }), "Roles accepted as the new baseline"); }} className="btn btn-ghost" style={{ minHeight: 46 }}>Accept current roles</button>
      </section>

      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Every action here is the same as the curl commands in RUNBOOK.md. <a href="/status">Status</a> · <a href="/launch">Launch</a></p>
    </main>
  );
}
