"use client";
import { useEffect, useRef, useState } from "react";

const COLL = ["HYPE", "kHYPE", "BTC", "ETH"] as const;
const BOR = ["USDC", "USDT0", "feUSD"] as const;
type Q = { lender: { id: string; name: string; logo: string }; borrowApy: number; maxLtv: number; open?: boolean };

/**
 * The embeddable "Borrow via Amphora" card. It never asks for a wallet inside the iframe: the button opens Amphora in
 * a new tab with the pair, amount and LTV filled in, so signing always happens on Amphora's own page.
 */
export default function BorrowEmbed({ site, theme, collateral, borrow, amount, ltv, lock, ref: partner }: { site: string; theme: "light" | "dark"; collateral: string; borrow: string; amount: string; ltv: string; lock: boolean; ref: string }) {
  const [c, setC] = useState(COLL.includes(collateral as never) ? collateral : "HYPE");
  const [b, setB] = useState(BOR.includes(borrow as never) ? borrow : "USDC");
  const [amt, setAmt] = useState(amount);
  const [l, setL] = useState(Math.min(80, Math.max(5, Number(ltv) || 35)));
  const box = useRef<HTMLDivElement>(null);
  const [rates, setRates] = useState<{ isLoading: boolean; data: Q[] }>({ isLoading: true, data: [] });
  useEffect(() => {
    let live = true;
    const load = () => fetch(`/api/rates?collateral=${c}&borrow=${b}`).then((r) => r.json()).then((j: { quotes?: Q[] }) => { if (live) setRates({ isLoading: false, data: j.quotes ?? [] }); }).catch(() => live && setRates({ isLoading: false, data: [] }));
    setRates((r) => ({ ...r, isLoading: true })); load();
    const t = setInterval(load, 60_000);
    return () => { live = false; clearInterval(t); };
  }, [c, b]);
  const quotes = (rates.data ?? []).filter((q) => q.open !== false && l / 100 <= q.maxLtv).slice(0, 3);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  // Tell the host page our height so it can size the iframe.
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => window.parent?.postMessage({ type: "amphora:height", height: Math.ceil(el.getBoundingClientRect().height) + 2 }, "*"));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const href = `${site}/app/borrow?collateral=${c}&borrow=${b}${amt ? `&amount=${encodeURIComponent(amt)}` : ""}&ltv=${l}${partner ? `&ref=${encodeURIComponent(partner)}` : ""}`;
  const chip = (on: boolean): React.CSSProperties => ({ minHeight: 32, padding: "0 10px", borderRadius: 999, border: 0, cursor: "pointer", fontSize: 13, fontWeight: 600, background: on ? "var(--navy)" : "var(--surface-2)", color: on ? "var(--on-navy)" : "var(--ink)" });
  return (
    <div ref={box} style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, fontFamily: "var(--font-sans)", color: "var(--ink)", background: "var(--surface)", borderRadius: 18, border: "1px solid var(--line)", maxWidth: 420 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><b style={{ fontSize: 16 }}>Borrow {b} against {c}</b><span style={{ fontSize: 11, color: "var(--muted)" }}>live · HyperEVM</span></div>
      {!lock && (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{COLL.map((x) => <button key={x} onClick={() => setC(x)} style={chip(c === x)}>{x}</button>)}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{BOR.map((x) => <button key={x} onClick={() => setB(x)} style={chip(b === x)}>{x === "USDT0" ? "USD₮0" : x}</button>)}</div>
        </>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <input inputMode="decimal" placeholder={`${c} amount`} value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Collateral amount" style={{ flex: 1, minWidth: 0, padding: "9px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 15 }} />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)" }}>LTV<input type="number" min={5} max={80} value={l} onChange={(e) => setL(Math.min(80, Math.max(5, Number(e.target.value) || 35)))} style={{ width: 56, padding: "8px 6px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }} />%</label>
      </div>
      {rates.isLoading ? <div className="shim" style={{ height: 96, borderRadius: 12 }} /> : quotes.length === 0 ? <div style={{ fontSize: 13, color: "var(--muted)" }}>No lender takes {l}% LTV on this pair right now.</div> : quotes.map((q, i) => (
        <div key={q.lender.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 12, background: i === 0 ? "var(--ok-bg)" : "var(--surface-2)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${site}${q.lender.logo}`} alt="" width={24} height={24} style={{ borderRadius: 6 }} />
          <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{q.lender.name}{i === 0 && <span style={{ marginLeft: 6, fontSize: 11, color: "var(--ok-fg)" }}>best</span>}</span>
          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{q.borrowApy.toFixed(2)}%</span>
        </div>
      ))}
      <a href={href} target="_blank" rel="noopener" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: 44, borderRadius: 999, background: "var(--navy)", color: "var(--on-navy)", fontWeight: 600, textDecoration: "none" }}>Borrow via Amphora ↗</a>
      <div style={{ fontSize: 11, color: "var(--muted)", textAlign: "center" }}>You sign on amphora.markets; this card never touches your wallet.</div>
    </div>
  );
}
