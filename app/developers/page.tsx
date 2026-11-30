import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { KeyPortal } from "@/components/KeyPortal";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Developers",
  description: "Amphora for builders: free API keys with higher limits and usage stats, the REST API, webhooks, MCP server, data hub and badges for HyperEVM lending data.",
  alternates: { canonical: "/developers" }
};
const pre: React.CSSProperties = { margin: 0, padding: 12, borderRadius: 12, background: "var(--surface-3)", fontSize: 12.5, overflowX: "auto" };

export default function Developers() {
  const tools: [string, string, string][] = [
    ["REST API", "/docs", "Rates, risk, grades, liquidation map, wallets and more under /api/v1."],
    ["Live stream", "/stream", "WebSocket feed of rates, wallet health, liquidation radar and status, pushed when they change."],
    ["Webhooks", "/webhooks", "Signed pushes for wallet health, liquidations, oracles, parameter changes and system risk."],
    ["MCP server", "/mcp", "Plug Amphora into Claude, ChatGPT or your own AI agent."],
    ["Data hub", "/data", "History as CSV or JSON, CC BY 4.0."],
    ["Badges", "/badges", "Live safety-grade badges to embed."],
    ["Widget", "/widget", "A drop-in collateral risk card for your site."]
  ];
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="dv" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Developers</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Build on HyperEVM credit data.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Everything on Amphora is open to use without a key. A free key gives you five times the per-minute limits, its own rate bucket and a usage view.</p>
      </div>
      <KeyPortal />
      <pre style={pre}>{`curl -H 'x-api-key: amk_…' ${SITE}/api/v1/grades`}</pre>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
        {tools.map(([t, h, d]) => <Link key={h} href={h} className="card" style={{ textDecoration: "none", color: "inherit", display: "flex", flexDirection: "column", gap: 4 }}><b>{t}</b><span style={{ fontSize: 13, color: "var(--ink-2)" }}>{d}</span></Link>)}
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Limits without a key: 240 calls a minute per IP (lower on heavy endpoints). With a key: 5x, counted per key. Fair use; abusive keys are revoked.</p>
    </main>
  );
}
