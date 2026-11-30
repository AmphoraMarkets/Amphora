"use client";
import { useEffect, useState } from "react";
import type { Rule } from "@/lib/alerts";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

const TEXT = {
  status: { on: "Stop incident alerts", off: "Notify me of incidents", done: "On. You get a push when something goes down and when it is back.", stop: "Incident alerts off." },
  system: { on: "Stop system-risk alerts", off: "Alert me when risk rises", done: "On. You get a push when a lender, market or vault's grade falls, or a liquidation cascade gets closer.", stop: "System-risk alerts off." }
} as const;

/** "Tell me when something breaks" (status) or "when system risk rises" (system): one rule on this browser's push subscription. */
export default function StatusSubscribe({ kind = "status" }: { kind?: "status" | "system" }) {
  const [ok, setOk] = useState<boolean | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const on = rules.some((r) => r.type === kind);
  const t = TEXT[kind];

  useEffect(() => {
    setOk("serviceWorker" in navigator && "PushManager" in window && !!KEY);
    navigator.serviceWorker?.ready.then((r) => r.pushManager.getSubscription()).then(async (s) => {
      if (!s) return;
      setSub(s);
      setRules((await (await fetch(`/api/alerts?endpoint=${encodeURIComponent(s.endpoint)}`)).json()).rules ?? []);
    }).catch(() => {});
  }, []);

  async function toggle() {
    setBusy(true); setMsg("");
    try {
      let s = sub;
      if (!s) {
        if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site.");
        s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) });
        setSub(s);
      }
      const keep = [...rules.filter((r) => r.type !== kind), ...(on ? [] : [{ id: kind, type: kind } as Rule])];
      const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: s.toJSON(), rules: keep }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save");
      setRules(j.rules);
      setMsg(on ? t.stop : t.done);
    } catch (e) { setMsg(String((e as Error).message ?? e)); }
    finally { setBusy(false); }
  }

  if (ok === false) return <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Push alerts are not available in this browser. On iPhone, add Amphora to the Home Screen first.</p>;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <button className={on ? "btn btn-ghost" : "btn btn-dark"} disabled={busy || ok === null} onClick={toggle}>{busy ? "Saving…" : on ? t.on : t.off}</button>
      {msg && <span style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</span>}
    </div>
  );
}
