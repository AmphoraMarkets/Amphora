import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";
import WidgetBuilder from "@/components/WidgetBuilder";
import { loadRisk } from "@/lib/riskdata";
import { SITE } from "@/lib/site";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "Safe LTV widget",
  description: "Embed a live safe-LTV card for HYPE, BTC, ETH and more on your own site. Free, no key, updates every 15 seconds.",
  alternates: { canonical: "/widget" }
};

export default async function WidgetPage() {
  const coins = (await loadRisk().catch(() => [])).map((r) => r.coin);
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      <div className="blob" style={{ width: 380, height: 380, left: -140, top: -80, background: "#BDF3E7" }} />
      <div className="blob" style={{ width: 340, height: 340, right: -120, top: 300, background: "#DCD7FF" }} />
      <header style={{ position: "sticky", top: 12, zIndex: 20, padding: "0 12px" }}>
        <div className="glass" style={{ maxWidth: 1080, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60, padding: "0 8px 0 18px", borderRadius: 999 }}>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="wg" /><Wordmark size={23} /><span className="label hide-sm" style={{ marginLeft: 8 }}>Widget</span></Link>
          <Link href="/app" className="btn btn-dark" style={{ minHeight: 46, padding: "0 20px" }}>Launch app <Icon name="arrow" size={16} /></Link>
        </div>
      </header>
      <main style={{ position: "relative", maxWidth: 1080, margin: "0 auto", padding: "40px 20px 100px" }}>
        <div className="label">For builders</div>
        <h1 className="serif" style={{ margin: "6px 0 12px", fontSize: "clamp(48px, 7vw, 84px)", lineHeight: 0.95 }}>Show <em className="grad">live</em> safe LTV anywhere.</h1>
        <p style={{ margin: "0 0 32px", maxWidth: 620, fontSize: 17, lineHeight: 1.6, color: "var(--ink-2)" }}>One line puts Amphora&rsquo;s depth-based safe LTV on your dashboard, docs or community page. Free, no API key. Prefer raw data? Use the <Link href="/docs#api" style={{ color: "var(--aqua-deep)" }}>Risk API</Link>.</p>
        <WidgetBuilder coins={coins.length ? coins : ["HYPE", "BTC", "ETH"]} site={SITE} />
      </main>
    </div>
  );
}
