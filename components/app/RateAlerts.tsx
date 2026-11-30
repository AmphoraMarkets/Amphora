"use client";
import { useEffect, useState } from "react";
import type { Rule } from "@/lib/alerts";
import { Notice } from "./Sheet";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

type Lender = { id: string; name: string; apy: number };

/** Push alerts for borrow rates: best rate below X, a lender above Y, or a cheaper lender appears. Works with the app closed. */
export default function RateAlerts({ borrow, collateral, lenders }: { borrow: string; collateral: string; lenders: Lender[] }) {
  const [support, setSupport] = useState<"ok" | "ios-install" | "no" | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const best = [...lenders].sort((a, b) => a.apy - b.apy)[0];
  const [below, setBelow] = useState<{ on: boolean; apy: string }>({ on: true, apy: "" });
  const [above, setAbove] = useState<{ on: boolean; lender: string; apy: string }>({ on: false, lender: "", apy: "" });
  const [cheaper, setCheaper] = useState<{ on: boolean; lender: string; pp: string }>({ on: false, lender: "", pp: "0.5" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null);

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !KEY) setSupport(ios && !standalone ? "ios-install" : "no");
    else setSupport("ok");
    navigator.serviceWorker?.ready.then((r) => r.pushManager.getSubscription()).then(async (s) => {
      if (!s) return;
      setSub(s);
      const j = await (await fetch(`/api/alerts?endpoint=${encodeURIComponent(s.endpoint)}`)).json();
      setRules(j.rules ?? []);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (best && !below.apy) setBelow((b) => ({ ...b, apy: Math.max(0.1, best.apy - 0.5).toFixed(2) }));
    if (lenders[0] && !above.lender) setAbove((a) => ({ ...a, lender: lenders[0].id, apy: (lenders[0].apy + 1).toFixed(2) }));
    if (lenders[0] && !cheaper.lender) setCheaper((c) => ({ ...c, lender: lenders[lenders.length - 1]?.id ?? lenders[0].id }));
  }, [lenders]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = (): Rule[] => {
    const tag = `${collateral}-${borrow}`;
    const out: Rule[] = [];
    if (below.on && Number(below.apy) > 0) out.push({ id: `below-${tag}`, type: "below", borrow, collateral, apy: Number(below.apy) } as Rule);
    if (above.on && above.lender && Number(above.apy) > 0) out.push({ id: `above-${above.lender}-${tag}`, type: "above", lender: above.lender, borrow, collateral, apy: Number(above.apy) } as Rule);
    if (cheaper.on && cheaper.lender && Number(cheaper.pp) > 0) out.push({ id: `cheaper-${cheaper.lender}-${tag}`, type: "cheaper", lender: cheaper.lender, borrow, collateral, pp: Number(cheaper.pp) } as Rule);
    return out;
  };

  async function save(clear = false) {
    setBusy(true); setMsg(null);
    try {
      let s = sub;
      if (!s) {
        if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
        const reg = await navigator.serviceWorker.ready;
        s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) });
        setSub(s);
      }
      // Rate alerts only: health, price and weekly alerts on the same phone are kept.
      const isRate = (r: Rule) => r.type === "below" || r.type === "above" || r.type === "cheaper";
      const keep = clear ? rules.filter((r) => !isRate(r)) : [...rules.filter((r) => !r.id.endsWith(`${collateral}-${borrow}`)), ...pending()];
      const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: s.toJSON(), rules: keep }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save alerts");
      setRules(j.rules);
      if (clear && keep.length === 0) { await s.unsubscribe().catch(() => {}); setSub(null); }
      setMsg({ tone: "ok", text: clear ? "Rate alerts turned off." : `Saved ${j.rules.length} alert${j.rules.length === 1 ? "" : "s"}. Checked every 30 minutes, at most one ping per alert every 12 hours.` });
    } catch (e) {
      setMsg({ tone: "error", text: String((e as Error).message ?? e) });
    } finally { setBusy(false); }
  }

  const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 14 };
  const num: React.CSSProperties = { width: 72, minHeight: 40, borderRadius: 10, border: "1px solid var(--line-2)", padding: "0 8px", fontSize: 14, fontFamily: "var(--font-mono)" };
  const sel: React.CSSProperties = { minHeight: 40, borderRadius: 10, border: "1px solid var(--line-2)", padding: "0 8px", fontSize: 14, background: "var(--surface)" };
  const box = (on: boolean, set: (v: boolean) => void, label: string) => <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} aria-label={label} style={{ width: 24, height: 24 }} />;
  const mine = rules.filter((r) => r.id.endsWith(`${collateral}-${borrow}`));

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Rate alerts · {borrow} vs {collateral}</div>
        {mine.length > 0 && <span className="pill pill-deep">{mine.length} on</span>}
      </div>
      {support === "ios-install" && <Notice tone="warn">On iPhone, alerts work once Amphora is on your Home Screen: tap Share, then Add to Home Screen, and open it from there.</Notice>}
      {support === "no" && <Notice tone="warn">This browser does not support push alerts.</Notice>}
      {support === "ok" && (
        <>
          <label style={row}>{box(below.on, (v) => setBelow({ ...below, on: v }), "Best rate below")}Best rate drops below <input inputMode="decimal" value={below.apy} onChange={(e) => setBelow({ ...below, apy: e.target.value.replace(/[^0-9.]/g, "") })} style={num} aria-label="Below percent" />%</label>
          <label style={row}>{box(above.on, (v) => setAbove({ ...above, on: v }), "Lender rate above")}
            <select value={above.lender} onChange={(e) => setAbove({ ...above, lender: e.target.value })} style={sel} aria-label="Lender">{lenders.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            rises above <input inputMode="decimal" value={above.apy} onChange={(e) => setAbove({ ...above, apy: e.target.value.replace(/[^0-9.]/g, "") })} style={num} aria-label="Above percent" />%</label>
          <label style={row}>{box(cheaper.on, (v) => setCheaper({ ...cheaper, on: v }), "Cheaper lender")}Another lender is <input inputMode="decimal" value={cheaper.pp} onChange={(e) => setCheaper({ ...cheaper, pp: e.target.value.replace(/[^0-9.]/g, "") })} style={num} aria-label="Points cheaper" /> pts cheaper than
            <select value={cheaper.lender} onChange={(e) => setCheaper({ ...cheaper, lender: e.target.value })} style={sel} aria-label="My lender">{lenders.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => save(false)} disabled={busy || pending().length === 0} className="btn btn-dark" style={{ minHeight: 46, flexGrow: 1, opacity: busy ? 0.6 : 1 }}>{busy ? "Saving…" : sub ? "Save alerts" : "Turn on alerts"}</button>
            {sub && <button onClick={() => save(true)} disabled={busy} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn off</button>}
          </div>
        </>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Push notifications from this browser, even when Amphora is closed. No account or email; Amphora stores only the browser&apos;s push address and your rules.</p>
    </div>
  );
}
