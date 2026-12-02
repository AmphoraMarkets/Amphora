"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark, Wordmark } from "../Mark";
import { Icon } from "../Icon";
import { BrandIcon } from "../BrandIcon";
import WalletButton from "./WalletButton";
import ThemeToggle from "./ThemeToggle";
import { WhatsNew } from "./SeenRelease";
import QuickSearch from "./QuickSearch";

type Item = { href: string; label: string; icon: string };
const MAIN: Item[] = [
  { href: "/app", label: "Dashboard", icon: "dashboard" },
  { href: "/app/borrow", label: "Borrow", icon: "borrow" },
  { href: "/app/earn", label: "Earn", icon: "earn" },
  { href: "/app/swap", label: "Swap", icon: "swap" },
  { href: "/app/markets", label: "Markets", icon: "markets" }
];
const MORE: Item[] = [
  { href: "/app/automations", label: "Automations", icon: "automations" },
  { href: "/app/history", label: "History", icon: "history" },
  { href: "/app/elysium", label: "Elysium", icon: "elysium" },
  { href: "/app/watch", label: "Watch a wallet", icon: "watch" },
  { href: "/app/permissions", label: "Permissions", icon: "permissions" },
  { href: "/app/curate", label: "Curator tools", icon: "curator" },
  { href: "/app/receive", label: "Receive a loan", icon: "receive" }
];
const INFO: Item[] = [
  { href: "/docs", label: "Docs", icon: "docs" },
  { href: "/status", label: "Status", icon: "status" },
  { href: "/track-record", label: "Track record", icon: "history" },
  { href: "/changelog", label: "What's new", icon: "spark" },
  { href: "/help", label: "Help", icon: "help" }
];

function Social() {
  const s = { display: "grid", placeItems: "center", width: 36, height: 36, borderRadius: 10, color: "var(--muted)", textDecoration: "none" } as const;
  return (
    <div style={{ display: "flex", gap: 4 }}>
      <a href="https://x.com/AmphoraMarkets" target="_blank" rel="noreferrer" aria-label="Amphora on X" style={s}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z" /></svg>
      </a>
      <a href="https://github.com/AmphoraMarkets/Amphora" target="_blank" rel="noreferrer" aria-label="Amphora on GitHub" style={s}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.5 9.5 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z" /></svg>
      </a>
    </div>
  );
}

function NavList({ active, onPick }: { active: (h: string) => boolean; onPick?: () => void }) {
  const [more, setMore] = useState(true);
  const row = (t: Item, small = false) => (
    <Link prefetch={false} key={t.href} href={t.href} onClick={onPick} aria-current={active(t.href) ? "page" : undefined} className="nav-row" data-small={small || undefined}>
      <BrandIcon name={t.icon} size={small ? 17 : 19} />{t.label}
    </Link>
  );
  return (
    <nav aria-label="App" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {MAIN.map((t) => row(t))}
      <button onClick={() => setMore(!more)} aria-expanded={more} className="nav-row" style={{ marginTop: 10, border: 0, background: "transparent", cursor: "pointer", width: "100%", font: "inherit" }}>
        <span style={{ transform: more ? "none" : "rotate(-90deg)", transition: "transform .2s", display: "grid" }}><Icon name="chevron" size={16} /></span>More
      </button>
      {more && <div style={{ display: "flex", flexDirection: "column", gap: 1, paddingLeft: 10 }}>{MORE.map((t) => row(t, true))}</div>}
      <div style={{ height: 1, background: "var(--line)", margin: "12px 8px" }} />
      {INFO.map((t) => row(t, true))}
    </nav>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [open]);
  // Warm the main pages one at a time once the page is idle, instead of all at once while it is still loading.
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const queue = MAIN.map((t) => t.href).filter((h) => h !== path);
    let id = 0, stop = false;
    const next = () => {
      const h = queue.shift();
      if (stop || !h) return;
      router.prefetch(h);
      id = w.requestIdleCallback ? w.requestIdleCallback(next, { timeout: 4000 }) : window.setTimeout(next, 800);
    };
    const start = window.setTimeout(next, 3500);
    return () => { stop = true; clearTimeout(start); if (w.cancelIdleCallback) w.cancelIdleCallback(id); else clearTimeout(id); };
  }, [path, router]);

  // Each copy of the mark needs its own gradient ids: a hidden copy's defs would blank the visible one.
  const brand = (id: string) => (
    <Link prefetch={false} href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", minHeight: 44 }}>
      <Mark size={22} id={id} /><Wordmark size={20} />
    </Link>
  );

  return (
    <div className="app-shell">
      {/* Desktop: a fixed sidebar. */}
      <aside className="app-side show-lg" aria-label="Sidebar">
        <div style={{ padding: "14px 14px 18px" }}>{brand("sb")}</div>
        <div style={{ flex: 1, overflowY: "auto", padding: "0 10px" }}><NavList active={active} /></div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderTop: "1px solid var(--line)" }}><Social /><ThemeToggle /></div>
      </aside>

      {/* Phone and tablet: a drawer from the left. */}
      {open && <div className="app-scrim hide-lg" onClick={() => setOpen(false)} aria-hidden />}
      <aside className="app-drawer hide-lg" data-open={open || undefined} aria-label="Menu" aria-hidden={!open} inert={!open || undefined}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 10px 14px 16px" }}>
          {brand("dr")}
          <button onClick={() => setOpen(false)} aria-label="Close menu" className="icon-btn"><Icon name="close" size={18} /></button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "0 10px" }}><NavList active={active} onPick={() => setOpen(false)} /></div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderTop: "1px solid var(--line)" }}><Social /><ThemeToggle /></div>
      </aside>

      <div className="app-main">
        <header className="app-top">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="icon-btn hide-lg"><Icon name="menu" size={20} /></button>
            <span className="hide-lg">{brand("hd")}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="show-lg" style={{ display: "contents" }}><WhatsNew /></span>
            <QuickSearch />
            <WalletButton />
          </div>
        </header>
        <main className="app-content"><div key={path} className="route-in">{children}</div></main>
      </div>
    </div>
  );
}
