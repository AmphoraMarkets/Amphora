"use client";
import { useEffect, useState } from "react";
import type { Rule } from "@/lib/alerts";
import { Notice } from "./Sheet";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
const LEVELS = [1.5, 1.3, 1.15];

/** Liquidation alerts by Web Push: checked every 5 minutes across HyperLend, HypurrFi, Felix and Morpho. */
export default function HealthAlerts({ wallet }: { wallet: `0x${string}` }) {
  const [support, setSupport] = useState<"ok" | "ios-install" | "no" | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [level, setLevel] = useState(1.3);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const id = `health-${wallet.toLowerCase()}`;
  const mine = rules.find((r) => r.id === id) as Extract<Rule, { type: "health" }> | undefined;

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    setSupport(!("serviceWorker" in navigator) || !("PushManager" in window) || !KEY ? (ios && !standalone ? "ios-install" : "no") : "ok");
    navigator.serviceWorker?.ready.then((r) => r.pushManager.getSubscription()).then(async (s) => {
      if (!s) return;
      setSub(s);
      const j = await (await fetch(`/api/alerts?endpoint=${encodeURIComponent(s.endpoint)}`)).json();
      setRules(j.rules ?? []);
      const h = (j.rules ?? []).find((r: Rule) => r.id === id) as { hf: number } | undefined;
      if (h) setLevel(h.hf);
    }).catch(() => {});
  }, [id]);

  async function save(on: boolean) {
    setBusy(true); setMsg(null);
    try {
      let s = sub;
      if (!s) {
        if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
        s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) });
        setSub(s);
      }
      const keep = [...rules.filter((r) => r.id !== id), ...(on ? [{ id, type: "health", wallet, hf: level } as Rule] : [])];
      const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: s.toJSON(), rules: keep }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save");
      setRules(j.rules);
      setMsg({ tone: "ok", text: on ? `On. This phone gets a ping when any loan drops below ${level} health. Tap it to open the fix.` : "Liquidation alerts off." });
    } catch (e) {
      setMsg({ tone: "error", text: String((e as Error).message ?? e) });
    } finally { setBusy(false); }
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Liquidation alerts</div>
        {mine && <span className="pill pill-deep">On · {mine.hf}</span>}
      </div>
      {support === "ios-install" && <Notice tone="warn">On iPhone, alerts work once Amphora is on your Home Screen: tap Share, then Add to Home Screen, and open it from there.</Notice>}
      {support === "no" && <Notice tone="warn">This browser does not support push alerts.</Notice>}
      {support === "ok" && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>Ping me when any loan&apos;s health factor drops below:</div>
          <div style={{ display: "flex", gap: 6 }}>
            {LEVELS.map((l) => <button key={l} onClick={() => setLevel(l)} aria-pressed={level === l} style={{ flexGrow: 1, minHeight: 40, borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: level === l ? "var(--navy)" : "var(--surface-2)", color: level === l ? "var(--on-navy)" : "var(--ink)" }}>{l}</button>)}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => save(true)} disabled={busy || (mine?.hf === level)} className="btn btn-dark" style={{ minHeight: 46, flexGrow: 1, opacity: busy || mine?.hf === level ? 0.6 : 1 }}>{busy ? "Saving…" : mine ? (mine.hf === level ? "Alerts on" : "Update") : "Turn on"}</button>
            {mine && <button onClick={() => save(false)} disabled={busy} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn off</button>}
          </div>
        </>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Checked every 5 minutes across HyperLend, HypurrFi, Felix and Morpho. Alerts can arrive late; they help, but they are not a guarantee against liquidation.</p>
    </div>
  );
}
