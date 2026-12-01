"use client";
import { useEffect, useState } from "react";
import type { Rule } from "@/lib/alerts";
import { Notice } from "./Sheet";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
const LEVELS = [1.5, 1.3, 1.15];

/** Liquidation alerts by Web Push: checked every 5 minutes across HyperLend, HypurrFi, Felix and Morpho. */
export default function HealthAlerts({ wallet, hasDebt = true }: { wallet: `0x${string}`; hasDebt?: boolean }) {
  const [support, setSupport] = useState<"ok" | "ios-install" | "no" | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [level, setLevel] = useState(1.3);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const id = `health-${wallet.toLowerCase()}`;
  const mine = rules.find((r) => r.id === id) as Extract<Rule, { type: "health" }> | undefined;
  const digestId = `digest-${wallet.toLowerCase()}`;
  const digest = rules.some((r) => r.id === digestId);
  const liqId = `liquidity-${wallet.toLowerCase()}`;
  const liq = rules.some((r) => r.id === liqId);
  const oddsId = `odds-${wallet.toLowerCase()}`;
  const odds = rules.find((r) => r.id === oddsId) as Extract<Rule, { type: "odds" }> | undefined;
  const [oddsPct, setOddsPct] = useState(5);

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

  // Price alerts: one-shot, removed once they fire.
  const [coin, setCoin] = useState<"HYPE" | "BTC" | "ETH">("HYPE");
  const [dir, setDir] = useState<"above" | "below">("below");
  const [px, setPx] = useState("");
  const prices = rules.filter((r) => r.type === "price") as Extract<Rule, { type: "price" }>[];

  async function persist(keep: Rule[], ok: string) {
    setBusy(true); setMsg(null);
    try {
      let s = sub;
      if (!s) {
        if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
        s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) });
        setSub(s);
      }
      const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: s.toJSON(), rules: keep }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save");
      setRules(j.rules);
      setMsg({ tone: "ok", text: ok });
    } catch (e) {
      setMsg({ tone: "error", text: String((e as Error).message ?? e) });
    } finally { setBusy(false); }
  }

  async function save(on: boolean, which: "health" | "digest" | "liquidity" | "odds" = "health", pctArg?: number) {
    setBusy(true); setMsg(null);
    try {
      let s = sub;
      if (!s) {
        if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
        s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(KEY) });
        setSub(s);
      }
      const rid = which === "health" ? id : which === "digest" ? digestId : which === "odds" ? oddsId : liqId;
      const rule = (which === "health" ? { id, type: "health", wallet, hf: level } : which === "digest" ? { id: digestId, type: "digest", wallet } : which === "odds" ? { id: oddsId, type: "odds", wallet, pct: pctArg ?? oddsPct } : { id: liqId, type: "liquidity", wallet }) as Rule;
      const keep = [...rules.filter((r) => r.id !== rid), ...(on ? [rule] : [])];
      const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: s.toJSON(), rules: keep }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save");
      setRules(j.rules);
      setMsg({ tone: "ok", text: which === "odds" ? (on ? `On. You get a ping when any loan's chance of liquidation in the next 30 days rises above ${pctArg ?? oddsPct}%.` : "Liquidation-odds alerts off.") : which === "liquidity" ? (on ? "On. You get a ping if less than 10% of a pool or vault you lend to can be withdrawn." : "Withdrawal-risk alerts off.") : which === "digest" ? (on ? "On. A summary arrives every Monday morning." : "Weekly summary off.") : on ? `On. This phone gets a ping when any loan drops below ${level} health. Tap it to open the fix.` : "Liquidation alerts off." });
    } catch (e) {
      setMsg({ tone: "error", text: String((e as Error).message ?? e) });
    } finally { setBusy(false); }
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Alerts on this phone</div>
        {mine && <span className="pill pill-deep">On · {mine.hf}</span>}
      </div>
      {support === "ios-install" && <Notice tone="warn">On iPhone, alerts work once Amphora is on your Home Screen: tap Share, then Add to Home Screen, and open it from there.</Notice>}
      {support === "no" && <Notice tone="warn">This browser does not support push alerts.</Notice>}
      {support === "ok" && (
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, minHeight: 40, cursor: "pointer" }}>
          <input type="checkbox" checked={digest} disabled={busy} onChange={(e) => save(e.target.checked, "digest")} style={{ width: 20, height: 20, accentColor: "var(--navy)" }} />
          <span>Weekly summary on Mondays: net interest, lowest health, cheapest loan</span>
        </label>
      )}
      {support === "ok" && (
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, minHeight: 40, cursor: "pointer" }}>
          <input type="checkbox" checked={liq} disabled={busy} onChange={(e) => save(e.target.checked, "liquidity")} style={{ width: 20, height: 20, accentColor: "var(--navy)" }} />
          <span>Withdrawal risk: ping me when a pool or vault I lend to has under 10% free to withdraw (and when its curator changes it)</span>
        </label>
      )}
      {support === "ok" && hasDebt && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>Ping me when any loan&apos;s health factor drops below (I also get a ping if a lender cuts LTV or freezes an asset I use):</div>
          <div style={{ display: "flex", gap: 6 }}>
            {LEVELS.map((l) => <button key={l} onClick={() => setLevel(l)} aria-pressed={level === l} style={{ flexGrow: 1, minHeight: 40, borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: level === l ? "var(--navy)" : "var(--surface-2)", color: level === l ? "var(--on-navy)" : "var(--ink)" }}>{l}</button>)}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => save(true)} disabled={busy || (mine?.hf === level)} className="btn btn-dark" style={{ minHeight: 46, flexGrow: 1, opacity: busy || mine?.hf === level ? 0.6 : 1 }}>{busy ? "Saving…" : mine ? (mine.hf === level ? "Alerts on" : "Update") : "Turn on"}</button>
            {mine && <button onClick={() => save(false)} disabled={busy} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn off</button>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line-2)", paddingTop: 12 }}>
            <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>Also ping me when a loan&apos;s <b>chance of liquidation in 30 days</b> rises above (uses each collateral&apos;s recent volatility, so it warns earlier when markets turn wild):</div>
            <div style={{ display: "flex", gap: 6 }} role="group" aria-label="Liquidation chance alert">
              {[2, 5, 10].map((p) => (
                <button key={p} onClick={() => { setOddsPct(p); save(true, "odds", p); }} disabled={busy} aria-pressed={odds?.pct === p}
                  style={{ flexGrow: 1, minHeight: 40, borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: odds?.pct === p ? "var(--navy)" : "var(--surface-2)", color: odds?.pct === p ? "var(--on-navy)" : "var(--ink)" }}>{p}%</button>
              ))}
              {odds && <button onClick={() => save(false, "odds")} disabled={busy} className="btn btn-ghost" style={{ minHeight: 40 }}>Off</button>}
            </div>
          </div>
        </>
      )}
      {support === "ok" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line-2)", paddingTop: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Price alerts</div>
          <div style={{ display: "flex", gap: 6 }}>
            <select aria-label="Coin" value={coin} onChange={(e) => setCoin(e.target.value as typeof coin)} style={{ minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 8px", background: "var(--surface)", color: "var(--ink)" }}>{["HYPE", "BTC", "ETH"].map((c) => <option key={c}>{c}</option>)}</select>
            <select aria-label="Direction" value={dir} onChange={(e) => setDir(e.target.value as typeof dir)} style={{ minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 8px", background: "var(--surface)", color: "var(--ink)" }}><option value="below">falls below</option><option value="above">rises above</option></select>
            <input inputMode="decimal" placeholder="$ price" aria-label="Price" value={px} onChange={(e) => setPx(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 10px", background: "var(--surface)", color: "var(--ink)" }} />
          </div>
          <button disabled={busy || !(Number(px) > 0) || prices.length >= 8} onClick={() => persist([...rules, { id: `price-${coin}-${dir}-${Date.now().toString(36)}`, type: "price", coin, dir, px: Number(px) } as Rule], `Set. You get one ping when ${coin} ${dir === "above" ? "rises above" : "falls below"} $${Number(px).toLocaleString()}.`).then(() => setPx(""))}
            className="btn btn-ghost" style={{ minHeight: 44, opacity: busy || !(Number(px) > 0) ? 0.6 : 1 }}>{prices.length >= 8 ? "Up to 8 price alerts" : "Add price alert"}</button>
          {prices.map((r) => (
            <div key={r.id} className="num" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13, background: "var(--surface-2)", borderRadius: 12, padding: "4px 4px 4px 12px" }}>
              <span>{r.coin} {r.dir === "above" ? "≥" : "≤"} ${r.px.toLocaleString()}</span>
              <button aria-label={`Remove ${r.coin} alert`} disabled={busy} onClick={() => persist(rules.filter((x) => x.id !== r.id), "Price alert removed.")} style={{ border: 0, background: "transparent", cursor: "pointer", minWidth: 36, minHeight: 36, fontSize: 16, color: "var(--ink)" }}>×</button>
            </div>
          ))}
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {hasDebt && <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Checked every 5 minutes across HyperLend, HypurrFi, Felix and Morpho. Alerts can arrive late; they help, but they are not a guarantee against liquidation.</p>}
    </div>
  );
}
