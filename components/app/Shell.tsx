"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Mark, Wordmark } from "../Mark";
import { Icon } from "../Icon";
import WalletButton from "./WalletButton";
import ThemeToggle from "./ThemeToggle";
import { WhatsNew } from "./SeenRelease";
import QuickSearch from "./QuickSearch";

const TABS = [
  { href: "/app", label: "Dashboard", icon: "home" },
  { href: "/app/borrow", label: "Borrow", icon: "borrow" },
  { href: "/app/earn", label: "Earn", icon: "earn" },
  { href: "/app/markets", label: "Markets", icon: "markets" },
  { href: "/app/elysium", label: "Elysium", icon: "bridge" }
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const active = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));
  // Warm the main tabs one at a time once the page is idle, instead of all at once while it is still loading.
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const queue = TABS.map((t) => t.href).filter((h) => h !== path);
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
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      <div className="blob" style={{ width: 300, height: 300, left: -110, top: 40, background: "#BDF3E7" }} />
      <div className="blob" style={{ width: 280, height: 280, right: -100, top: 260, background: "#DCD7FF" }} />
      <header style={{ position: "sticky", top: 10, zIndex: 20, padding: "0 10px" }}>
        <div className="glass" style={{ maxWidth: 1080, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "4px 4px 4px 14px", borderRadius: 999 }}>
          <Link prefetch={false} href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", minHeight: 44 }}>
            <Mark size={26} id="hd" /><Wordmark size={22} />
          </Link>
          <nav className="hide-md" aria-label="App" style={{ display: "flex", gap: 4 }}>
            {TABS.map((t) => (
              <Link prefetch={false} key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}
                style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 16px", borderRadius: 999, textDecoration: "none", fontSize: 15, fontWeight: 600, color: active(t.href) ? "var(--on-navy)" : "var(--ink-2)", background: active(t.href) ? "var(--navy)" : "transparent" }}>
                {t.label}
              </Link>
            ))}
          </nav>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="hide-sm" style={{ display: "contents" }}><WhatsNew /></span><QuickSearch /><Link prefetch={false} className="hide-sm" href="/help" aria-label="Help center" title="Help center" style={{ display: "grid", placeItems: "center", width: 40, height: 40, borderRadius: 999, textDecoration: "none", fontWeight: 700, fontSize: 16, color: "var(--ink-2)", boxShadow: "inset 0 0 0 1.5px var(--line-2)" }}>?</Link><ThemeToggle /><WalletButton /></div>
        </div>
      </header>
      <main style={{ position: "relative", maxWidth: 1080, margin: "0 auto", padding: "28px 20px 130px" }}>{children}</main>
      <nav className="show-md glass" aria-label="App" style={{ position: "fixed", left: 14, right: 14, maxWidth: 640, margin: "0 auto", bottom: 16, zIndex: 20, display: "flex", gap: 2, padding: 6, borderRadius: 24 }}>
        {TABS.map((t) => (
          <Link prefetch={false} key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}
            style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, padding: "7px 0", minHeight: 52, borderRadius: 18, textDecoration: "none", fontSize: 11, fontWeight: 600, color: active(t.href) ? "var(--on-navy)" : "var(--ink-2)", background: active(t.href) ? "var(--navy)" : "transparent" }}>
            <Icon name={t.icon} size={21} />{t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
