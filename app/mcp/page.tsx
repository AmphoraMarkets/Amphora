import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { TOOLS } from "@/lib/mcp";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Amphora MCP server",
  description: "Connect Claude, ChatGPT or any MCP client to Amphora: HyperEVM borrow and lend rates, safety grades, liquidation map, wallet loans and unsigned lend transactions.",
  alternates: { canonical: "/mcp" }
};
const pre: React.CSSProperties = { margin: 0, padding: 14, borderRadius: 12, background: "var(--surface-3)", fontSize: 12.5, lineHeight: 1.55, overflowX: "auto" };

export default function Mcp() {
  const url = `${SITE}/api/mcp`;
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="mc" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Developers · MCP server</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Amphora, for your AI agent.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Add Amphora to Claude, ChatGPT, Cursor or your own agent as a remote MCP server. It can compare HyperEVM rates, check safety grades and liquidation risk, read a wallet&apos;s loans and prepare lend transactions for you to sign. No key needed; Amphora never holds keys or sends anything.</p>
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Server URL</div>
        <pre style={pre}>{url}</pre>
        <div className="label">Claude (Settings → Connectors → Add custom connector), or a config file</div>
        <pre style={pre}>{`{
  "mcpServers": {
    "amphora": { "type": "http", "url": "${url}" }
  }
}`}</pre>
        <div className="label">Claude Code</div>
        <pre style={pre}>{`claude mcp add --transport http amphora ${url}`}</pre>
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Tools</div>
        {TOOLS.map((t) => <div key={t.name} style={{ fontSize: 14, lineHeight: 1.5 }}><code>{t.name}</code> · {t.description}</div>)}
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Try it</div>
        <pre style={pre}>{`curl -s ${url} -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"borrow_rates","arguments":{"collateral":"HYPE","borrow":"USDC"}}}'`}</pre>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Data, not advice. Transactions from <code>prepare_lend</code> are unsigned; check them in your wallet. <Link href="/docs">REST API</Link> · <Link href="/webhooks">Webhooks</Link></p>
    </main>
  );
}
