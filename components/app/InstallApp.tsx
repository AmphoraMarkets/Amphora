"use client";
import { useEffect, useState } from "react";
import { Icon } from "../Icon";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** "Install app" card: native prompt on Android/desktop Chrome, Add-to-Home-Screen steps on iOS. */
export default function InstallApp() {
  const [evt, setEvt] = useState<BIPEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    let dismissed = false;
    try { dismissed = !!localStorage.getItem("amphora-install-dismissed"); } catch {}
    if (standalone || dismissed) return;
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
    setIos(isIos);
    if (isIos) setHidden(false);
    const on = (e: Event) => { e.preventDefault(); setEvt(e as BIPEvent); setHidden(false); };
    window.addEventListener("beforeinstallprompt", on);
    const done = () => setHidden(true);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("beforeinstallprompt", on); window.removeEventListener("appinstalled", done); };
  }, []);
  if (hidden) return null;
  const dismiss = () => { try { localStorage.setItem("amphora-install-dismissed", "1"); } catch {} setHidden(true); };
  return (
    <div className="card rise" style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <img src="/icons/icon-192.png" alt="" width={44} height={44} style={{ borderRadius: 12, flexShrink: 0 }} />
      <div style={{ flexGrow: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>Install Amphora</div>
        <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.45 }}>
          {ios ? <>Tap <b>Share</b> <span aria-hidden>⎋</span> then <b>Add to Home Screen</b>.</> : "Open it from your home screen, full screen and fast."}
        </div>
      </div>
      {!ios && evt && <button onClick={async () => { await evt.prompt(); const c = await evt.userChoice; if (c.outcome === "accepted") setHidden(true); }} className="btn btn-dark" style={{ minHeight: 44, padding: "0 16px", fontSize: 14 }}>Install <Icon name="borrow" size={14} /></button>}
      <button onClick={dismiss} aria-label="Dismiss" style={{ width: 44, height: 44, border: 0, background: "transparent", cursor: "pointer", fontSize: 20, color: "var(--muted)" }}>×</button>
    </div>
  );
}
