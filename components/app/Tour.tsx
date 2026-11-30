"use client";
import { useCallback, useEffect, useState } from "react";

const KEY = "amphora-tour-v1";
type Step = { sel: string; title: string; body: string };
const STEPS: Step[] = [
  { sel: '[data-tour="loans"]', title: "All your loans in one place", body: "HyperLend, HypurrFi, Morpho, Felix and Euler, each with its health and how far prices can fall before liquidation." },
  { sel: '[data-tour="manage"]', title: "One menu per loan", body: "Protect (auto-protect, stops), move (cheaper lender, other collateral, another wallet), automate or close: all inside this menu." },
  { sel: 'a[href="/app/borrow"]', title: "Borrow at the best rate", body: "Every lender ranked by live rate, big borrows split across lenders, rate orders, and a 90-day backtest before you sign." },
  { sel: 'a[href="/app/earn"]', title: "Earn and let it run", body: "Pools, vaults, Felix Stability Pools and fixed yield. Vault deposits can move to the best vault and pay down your loan by themselves." },
  { sel: 'a[href="/help"]', title: "Help and docs", body: "Guides, a glossary and full docs (press ⌘K there to search). You can replay this tour from the Help center." }
];

/** A short spotlight tour of the app for first-time visitors (and from Help → Take the tour). */
export default function Tour() {
  const [i, setI] = useState(-1);
  const [box, setBox] = useState<DOMRect | null>(null);
  const visible = useCallback((from: number) => { for (let k = from; k < STEPS.length; k++) { const el = document.querySelector(STEPS[k].sel); if (el && (el as HTMLElement).offsetParent !== null) return k; } return -1; }, []);
  useEffect(() => {
    let start = false;
    // Automated browsers (tests) only get the tour when asked for it with ?tour=1.
    try { start = new URLSearchParams(window.location.search).get("tour") === "1" || (!localStorage.getItem(KEY) && !navigator.webdriver); } catch { /* ignore */ }
    if (!start) return;
    const t = setTimeout(() => setI(visible(0)), 1200);
    return () => clearTimeout(t);
  }, [visible]);
  useEffect(() => {
    if (i < 0) return;
    const el = document.querySelector(STEPS[i].sel) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const upd = () => setBox(el.getBoundingClientRect());
    const t = setTimeout(upd, 350);
    window.addEventListener("resize", upd); window.addEventListener("scroll", upd, true);
    return () => { clearTimeout(t); window.removeEventListener("resize", upd); window.removeEventListener("scroll", upd, true); };
  }, [i]);
  const end = () => { try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } setI(-1); setBox(null); };
  if (i < 0 || !box) return null;
  const s = STEPS[i], next = visible(i + 1);
  const below = box.bottom + 190 < window.innerHeight;
  const left = Math.max(12, Math.min(window.innerWidth - 332, box.left));
  return (
    <div role="dialog" aria-label="Tour" style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none" }}>
      <div style={{ position: "fixed", left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12, borderRadius: 14, boxShadow: "0 0 0 9999px rgba(10,18,34,0.55)", transition: "all .25s" }} />
      <div style={{ position: "fixed", left, top: below ? box.bottom + 14 : Math.max(12, box.top - 180), width: 320, pointerEvents: "auto", background: "var(--surface)", borderRadius: 16, padding: 16, boxShadow: "0 20px 60px rgba(0,0,0,0.3)" }}>
        <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{i + 1} / {STEPS.length}</div>
        <div style={{ fontWeight: 650, fontSize: 16, margin: "2px 0 4px" }}>{s.title}</div>
        <div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>{s.body}</div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12 }}>
          <button onClick={end} className="btn btn-ghost" style={{ minHeight: 36, fontSize: 13 }}>Skip</button>
          <button onClick={() => (next >= 0 ? setI(next) : end())} className="btn btn-dark" style={{ minHeight: 36, fontSize: 13 }}>{next >= 0 ? "Next" : "Done"}</button>
        </div>
      </div>
    </div>
  );
}
