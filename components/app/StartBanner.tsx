"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "../Icon";

/** Nudges first-time visitors to the guided start until they finish it or dismiss it. */
export default function StartBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => { try { setShow(!localStorage.getItem("amphora-onboarded") && !localStorage.getItem("amphora-start-dismissed")); } catch {} }, []);
  if (!show) return null;
  return (
    <div className="card rise" style={{ display: "flex", alignItems: "center", gap: 12, background: "var(--banner-bg)" }}>
      <div style={{ flexGrow: 1 }}>
        <div style={{ fontWeight: 600 }}>New to Amphora?</div>
        <div style={{ fontSize: 13, color: "var(--ink-2)" }}>Four guided steps to your first loan, stake or hedge.</div>
      </div>
      <Link prefetch={false} href="/app/start" aria-label="Start the guided setup" className="btn btn-dark" style={{ minHeight: 44, padding: "0 16px", fontSize: 14 }}>Start setup <Icon name="arrow" size={14} /></Link>
      <button onClick={() => { try { localStorage.setItem("amphora-start-dismissed", "1"); } catch {} setShow(false); }} aria-label="Dismiss" style={{ width: 44, height: 44, border: 0, background: "transparent", cursor: "pointer", fontSize: 20, color: "var(--muted)" }}>×</button>
    </div>
  );
}
