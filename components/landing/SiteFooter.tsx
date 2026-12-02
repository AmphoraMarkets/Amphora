import ThemeToggle from "@/components/app/ThemeToggle";
import Link from "next/link";
import { Mark } from "@/components/Mark";
import { Icon } from "@/components/Icon";

const FOOT_LINK: React.CSSProperties = { color: "rgba(255,255,255,0.86)", textDecoration: "none", fontSize: 14.5, padding: "5px 0", minHeight: 30, display: "inline-flex", alignItems: "center" };
/** Footer: the pages people look for, a few per group. Everything else is one tap away in the data hub and docs. */
const FOOTER: [string, [string, string][]][] = [
  ["Product", [["Borrow", "/app/borrow"], ["Earn", "/app/earn"], ["Markets", "/app/markets"], ["Your automations", "/app/automations"], ["Safe App", "/safe"]]],
  ["Risk data", [["Liquidation radar", "/radar"], ["Safety grades", "/grades"], ["Compare lenders", "/compare"], ["Lender X-ray", "/lenders"], ["Vault X-ray", "/vaults"], ["All data →", "/data"]]],
  ["Build", [["Docs", "/docs"], ["API", "/docs/api"], ["SDK", "/docs/sdk"], ["Webhooks", "/webhooks"], ["MCP server", "/mcp"]]],
  ["Trust", [["Launch", "/launch"], ["Security", "/security"], ["Status", "/status"], ["Help center", "/help"], ["What's new", "/changelog"], ["GitHub", "https://github.com/AmphoraMarkets/Amphora"], ["X (Twitter)", "https://x.com/AmphoraMarkets"]]]
];

/** Site-wide footer for public pages: short groups, live status, X, GitHub and a legal line. */
export default function SiteFooter() {
  return (
  <footer style={{ position: "relative", zIndex: 1, background: "var(--foot-bg)", borderTop: "1px solid var(--line)", color: "rgba(255,255,255,0.86)" }}>
    {/* Closing call to action, merged into the footer. */}
    <div className="wrap" style={{ paddingTop: "clamp(36px, 5vw, 60px)", paddingBottom: "clamp(28px, 4vw, 44px)", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16, borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
      <div className="serif" style={{ fontSize: "clamp(30px, 4vw, 48px)", lineHeight: 1, color: "#fff" }}>Fill your <em style={{ color: "#5fd4c0" }}>vessel.</em></div>
      <Link prefetch={false} href="/app" className="btn btn-aqua" style={{ minHeight: 50, padding: "0 24px", fontSize: 15.5 }}>Open app <Icon name="arrow" size={16} /></Link>
    </div>
    <div className="wrap" style={{ paddingTop: "clamp(40px, 6vw, 72px)", paddingBottom: 28, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "36px 48px" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 320 }}>
        <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", color: "#fff" }}><Mark size={26} id="ft" /><span style={{ fontFamily: "var(--brand)", fontWeight: 600, fontSize: 22, letterSpacing: "-0.02em", color: "#fff" }}>amphora<span style={{ color: "#1FB5A6" }}>.</span></span></Link>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "rgba(255,255,255,0.62)" }}>Credit that knows the market: the best rate across every lender in the Hyperliquid stack, limits from real order-book depth, and loans that look after themselves.</p>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Link href="/status" style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 10px", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 6, fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.08em", color: "#fff", textDecoration: "none" }}><span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: "#2FD3A5" }} />LIVE STATUS</Link>
          <a href="https://x.com/AmphoraMarkets" aria-label="Amphora on X" target="_blank" rel="noopener" style={{ width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 6, color: "#fff" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M18.9 1.2h3.68l-8.04 9.19L24 22.8h-7.4l-5.8-7.58-6.63 7.58H.48l8.6-9.83L0 1.2h7.59l5.24 6.93 6.07-6.93Zm-1.29 19.4h2.04L6.48 3.27H4.3L17.6 20.6Z" /></svg>
          </a>
          <a href="https://github.com/AmphoraMarkets/Amphora" aria-label="GitHub" style={{ width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 6, color: "#fff" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" /></svg>
          </a>
        </div>
      </div>
      {/* Desktop: four open columns. Phone: one collapsible group each, so the footer stays short. */}
      <div className="hide-sm" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: "28px 24px" }}>
        {FOOTER.map(([title, links]) => (
          <nav key={title} aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(255,255,255,0.45)", marginBottom: 8 }}>{title}</span>
            {links.map(([label, href]) => href.startsWith("http")
              ? <a key={href} href={href} style={FOOT_LINK}>{label}</a>
              : <Link key={href} href={href} style={FOOT_LINK}>{label}</Link>)}
          </nav>
        ))}
      </div>
      <div className="show-sm" style={{ display: "flex", flexDirection: "column" }}>
        {FOOTER.map(([title, links]) => (
          <details key={title} className="foot-group">
            <summary>{title}<span className="faq-plus" aria-hidden>+</span></summary>
            <nav aria-label={title} style={{ display: "flex", flexDirection: "column", padding: "0 0 12px" }}>
              {links.map(([label, href]) => href.startsWith("http")
                ? <a key={href} href={href} style={FOOT_LINK}>{label}</a>
                : <Link key={href} href={href} style={FOOT_LINK}>{label}</Link>)}
            </nav>
          </details>
        ))}
      </div>
    </div>
    <div className="wrap" style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 16, paddingBottom: 28, display: "flex", flexWrap: "wrap", gap: "8px 18px", fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: "rgba(255,255,255,0.45)", alignItems: "center" }}>
      <span>© {new Date().getFullYear()} Amphora</span><span>Not investment advice</span>
      <Link href="/terms" style={{ color: "inherit", textDecoration: "none" }}>Terms</Link>
      <Link href="/privacy" style={{ color: "inherit", textDecoration: "none" }}>Privacy</Link>
      <a href="https://elysium.kinetiq.xyz/explorer" style={{ color: "inherit", textDecoration: "none" }}>Elysium explorer</a>
      <Link href="/security" style={{ color: "inherit", textDecoration: "none" }}>Report a bug</Link>
      <span style={{ marginLeft: "auto" }}><ThemeToggle /></span>
    </div>
  </footer>
  );
}
