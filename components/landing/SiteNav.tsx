"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";

const LINKS: [string, string][] = [["Product", "/#products"], ["Why Amphora", "/#risk"], ["Safety", "/#security"], ["Docs", "/docs"], ["Help", "/help"]];

/** Compact top bar: logo, section links (desktop), a menu sheet (phone) and Open app. */
export default function SiteNav() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (!open) return () => { document.body.style.overflow = ""; };
    sheet.current?.querySelector<HTMLElement>("a")?.focus();
    // Escape closes the menu and puts focus back on the button; Tab stays inside the open sheet.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); toggle.current?.focus(); return; }
      if (e.key !== "Tab" || !sheet.current) return;
      const items = [toggle.current, ...sheet.current.querySelectorAll<HTMLElement>("a")].filter(Boolean) as HTMLElement[];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = ""; document.removeEventListener("keydown", onKey); };
  }, [open]);
  const link: React.CSSProperties = { color: "var(--ink-2)", textDecoration: "none", fontSize: 14.5, fontWeight: 500 };
  return (
    <>
    <header style={{ position: "sticky", top: 0, zIndex: 30, background: "rgba(var(--veil),0.86)", backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)", borderBottom: "1px solid var(--line)" }}>
      <div className="wrap" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 58 }}>
        <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
          <Mark size={24} id="nv" /><Wordmark size={21} />
        </Link>
        <nav aria-label="Main" style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <span className="hide-sm" style={{ display: "flex", gap: 22 }}>{LINKS.map(([l, h]) => <a key={l} href={h} style={link}>{l}</a>)}</span>
          <button ref={toggle} className="show-sm" aria-controls="site-menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}
            style={{ width: 42, height: 42, borderRadius: 10, border: "1px solid var(--line-2)", background: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--ink)" }}>
            <span aria-hidden style={{ fontSize: 18, lineHeight: 1 }}>{open ? "✕" : "☰"}</span>
          </button>
          <Link prefetch={false} href="/app" className="btn btn-dark" style={{ minHeight: 42, padding: "0 16px", fontSize: 14.5 }}>Open app <Icon name="arrow" size={15} /></Link>
        </nav>
      </div>
    </header>
    {/* Outside the header: its backdrop blur would otherwise trap a fixed-position sheet inside the bar. */}
    {open && (
        <div ref={sheet} id="site-menu" role="dialog" aria-modal="true" aria-label="Menu" className="show-sm" style={{ position: "fixed", inset: "58px 0 0 0", zIndex: 29, background: "rgb(var(--veil))", padding: "8px 20px 40px", display: "flex", flexDirection: "column", overflowY: "auto" }}>
          {LINKS.map(([l, h]) => (
            <a key={l} href={h} onClick={() => setOpen(false)} style={{ ...link, fontSize: 22, fontWeight: 650, letterSpacing: "-0.02em", color: "var(--ink)", padding: "16px 0", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              {l}<Icon name="arrow" size={18} />
            </a>
          ))}
          <Link prefetch={false} href="/app" onClick={() => setOpen(false)} className="btn btn-dark" style={{ minHeight: 52, marginTop: 24, fontSize: 16 }}>Open app <Icon name="arrow" size={16} /></Link>
        </div>
    )}
    </>
  );
}
