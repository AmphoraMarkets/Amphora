"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mark, Wordmark } from "../Mark";
import { Icon } from "../Icon";
import WalletButton from "./WalletButton";
import ThemeToggle from "./ThemeToggle";
import { WhatsNew } from "./SeenRelease";

const TABS = [
  { href: "/app", label: "Dashboard", icon: "home" },
  { href: "/app/borrow", label: "Borrow", icon: "borrow" },
  { href: "/app/earn", label: "Earn", icon: "earn" },
  { href: "/app/markets", label: "Markets", icon: "markets" },
  { href: "/app/elysium", label: "Elysium", icon: "bridge" }
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const active = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      <div className="blob" style={{ width: 300, height: 300, left: -110, top: 40, background: "#BDF3E7" }} />
      <div className="blob" style={{ width: 280, height: 280, right: -100, top: 260, background: "#DCD7FF" }} />
      <header style={{ position: "sticky", top: 10, zIndex: 20, padding: "0 10px" }}>
        <div className="glass" style={{ maxWidth: 1080, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "4px 4px 4px 14px", borderRadius: 999 }}>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", minHeight: 44 }}>
            <Mark size={26} id="hd" /><Wordmark size={22} />
          </Link>
          <nav className="hide-sm" aria-label="App" style={{ display: "flex", gap: 4 }}>
            {TABS.map((t) => (
              <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}
                style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 16px", borderRadius: 999, textDecoration: "none", fontSize: 15, fontWeight: 600, color: active(t.href) ? "var(--on-navy)" : "var(--ink-2)", background: active(t.href) ? "var(--navy)" : "transparent" }}>
                {t.label}
              </Link>
            ))}
          </nav>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="hide-sm" style={{ display: "contents" }}><WhatsNew /></span><Link href="/help" aria-label="Help center" title="Help center" style={{ display: "grid", placeItems: "center", width: 40, height: 40, borderRadius: 999, textDecoration: "none", fontWeight: 700, fontSize: 16, color: "var(--ink-2)", boxShadow: "inset 0 0 0 1.5px var(--line-2)" }}>?</Link><ThemeToggle /><WalletButton /></div>
        </div>
      </header>
      <main style={{ position: "relative", maxWidth: 1080, margin: "0 auto", padding: "28px 20px 130px" }}>{children}</main>
      <nav className="show-sm glass" aria-label="App" style={{ position: "fixed", left: 14, right: 14, bottom: 16, zIndex: 20, display: "flex", gap: 2, padding: 6, borderRadius: 24 }}>
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}
            style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, padding: "7px 0", minHeight: 52, borderRadius: 18, textDecoration: "none", fontSize: 11, fontWeight: 600, color: active(t.href) ? "var(--on-navy)" : "var(--ink-2)", background: active(t.href) ? "var(--navy)" : "transparent" }}>
            <Icon name={t.icon} size={21} />{t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
