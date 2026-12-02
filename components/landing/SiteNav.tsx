"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { BrandIcon } from "@/components/BrandIcon";

type Item = { label: string; href: string; icon: string; desc: string };
type Group = { id: string; label: string; items: Item[]; aside: { title: string; text: string; href: string; cta: string } };

const GROUPS: Group[] = [
  {
    id: "product", label: "Product",
    items: [
      { label: "Borrow", href: "/app/borrow", icon: "borrow", desc: "The cheapest live rate across every lender" },
      { label: "Earn", href: "/app/earn", icon: "earn", desc: "Staking, fixed yield and curated vaults" },
      { label: "Automations", href: "/app/automations", icon: "automations", desc: "Auto-protect, stop-loss, auto-refinance" },
      { label: "Safe App", href: "/safe", icon: "safe", desc: "Run Amphora from a team multisig" }
    ],
    aside: { title: "Try it without a wallet", text: "The demo shows a full portfolio with loans across lenders, health and automations.", href: "/app?demo=1", cta: "Open the demo" }
  },
  {
    id: "data", label: "Data",
    items: [
      { label: "Markets", href: "/app/markets", icon: "markets", desc: "Safe LTV for every market, from depth" },
      { label: "Liquidation radar", href: "/radar", icon: "radar", desc: "Loans close to their liquidation price" },
      { label: "Compare lenders", href: "/compare", icon: "compare", desc: "Rates, limits and grades side by side" },
      { label: "Safety grades", href: "/grades", icon: "grades", desc: "How each lender and market scores" },
      { label: "Track record", href: "/track-record", icon: "history", desc: "Vault returns, keeper actions and uptime since launch" }
    ],
    aside: { title: "Open data", text: "Every number on Amphora is public, with the source it came from.", href: "/data", cta: "Browse all data" }
  },
  {
    id: "dev", label: "Developers",
    items: [
      { label: "Docs", href: "/docs", icon: "docs", desc: "How Amphora works, end to end" },
      { label: "API", href: "/docs/api", icon: "api", desc: "Risk, rates and wallets over REST" },
      { label: "SDK", href: "/docs/sdk", icon: "sdk", desc: "TypeScript client and live stream" },
      { label: "MCP server", href: "/mcp", icon: "mcp", desc: "Amphora's data for AI agents" }
    ],
    aside: { title: "Webhooks", text: "Signed events when a loan's health, a rate or a market tier changes.", href: "/webhooks", cta: "Set up webhooks" }
  }
];
const PLAIN: [string, string][] = [["Security", "/security"], ["Help", "/help"]];

/** Top bar: logo, three dropdown groups and two links (desktop), a full menu sheet (phone), and Open app. */
export default function SiteNav() {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => { setOpen(false); setMenu(null); }, [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (!open) return () => { document.body.style.overflow = ""; };
    sheet.current?.querySelector<HTMLElement>("a")?.focus();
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
  useEffect(() => {
    if (!menu) return;
    const out = (e: MouseEvent) => { if (bar.current && !bar.current.contains(e.target as Node)) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("mousedown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [menu]);
  const g = GROUPS.find((x) => x.id === menu);

  return (
    <>
    <header className="sn" onMouseLeave={() => setMenu(null)}>
      <div ref={bar} className="wrap sn-bar">
        <Link href="/" aria-label="Amphora home" className="sn-brand"><Mark size={24} id="nv" /><Wordmark size={20} /></Link>
        <nav aria-label="Main" className="sn-links hide-sm">
          {GROUPS.map((x) => (
            <button key={x.id} className="sn-top" aria-expanded={menu === x.id} aria-controls={`sn-${x.id}`} onClick={() => setMenu(menu === x.id ? null : x.id)} onMouseEnter={() => setMenu(x.id)}>
              {x.label}<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </button>
          ))}
          {PLAIN.map(([l, h]) => <Link key={l} href={h} className="sn-top" onMouseEnter={() => setMenu(null)}>{l}</Link>)}
        </nav>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button ref={toggle} className="show-sm sn-burger" aria-controls="site-menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>{open ? <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /> : <path d="M2 5h14M2 9h14M2 13h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />}</svg>
          </button>
          <Link prefetch={false} href="/app" className="btn btn-dark sn-cta">Open app</Link>
        </div>
      </div>
      {g && (
        <div id={`sn-${g.id}`} className="sn-panel hide-sm" role="region" aria-label={g.label}>
          <div className="wrap sn-panel-grid">
            <div className="sn-items">
              {g.items.map((it) => (
                <Link key={it.href} href={it.href} prefetch={false} className="sn-item" onClick={() => setMenu(null)}>
                  <span className="sn-icon"><BrandIcon name={it.icon} size={20} /></span>
                  <span><b>{it.label}</b><small>{it.desc}</small></span>
                </Link>
              ))}
            </div>
            <Link href={g.aside.href} prefetch={false} className="sn-aside" onClick={() => setMenu(null)}>
              <b>{g.aside.title}</b><span>{g.aside.text}</span><em>{g.aside.cta}</em>
            </Link>
          </div>
        </div>
      )}
    </header>
    {open && (
      <div ref={sheet} id="site-menu" role="dialog" aria-modal="true" aria-label="Menu" className="show-sm sn-sheet">
        {GROUPS.map((x) => (
          <div key={x.id} className="sn-sheet-group">
            <div className="sn-sheet-title">{x.label}</div>
            {x.items.map((it) => (
              <Link key={it.href} href={it.href} prefetch={false} onClick={() => setOpen(false)} className="sn-item">
                <span className="sn-icon"><BrandIcon name={it.icon} size={20} /></span>
                <span><b>{it.label}</b><small>{it.desc}</small></span>
              </Link>
            ))}
          </div>
        ))}
        <div className="sn-sheet-group" style={{ display: "flex", gap: 18 }}>
          {PLAIN.map(([l, h]) => <Link key={l} href={h} onClick={() => setOpen(false)} className="sn-plain">{l}</Link>)}
        </div>
        <Link prefetch={false} href="/app" onClick={() => setOpen(false)} className="btn btn-dark" style={{ minHeight: 52, marginTop: 8, fontSize: 16, borderRadius: 12 }}>Open app</Link>
      </div>
    )}
    </>
  );
}
