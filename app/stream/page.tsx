import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { STREAM_LIMITS, TOPIC_HELP } from "@/lib/stream";

export const metadata: Metadata = {
  title: "Live stream",
  description: "A WebSocket feed from Amphora: borrow rates, wallet loan health, the liquidation radar and system status on HyperEVM, pushed when they change.",
  alternates: { canonical: "/stream" }
};

const pre: React.CSSProperties = { margin: 0, padding: 14, borderRadius: 12, background: "var(--surface-3)", fontSize: 12.5, lineHeight: 1.55, overflowX: "auto" };

const js = `const ws = new WebSocket("wss://amphora-seven.vercel.app/api/v1/stream"); // ?key=amk_… for higher limits
ws.onopen = () => ws.send(JSON.stringify({
  subscribe: ["rates:HYPE/USDC", "wallet:0xYourWallet", "radar"]
}));
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.type === "update") console.log(m.topic, m.data);
  if (m.type === "bye") { /* reconnect */ }
};`;

const sdk = `import { stream } from "@amphora-markets/sdk";

const s = stream(["rates:HYPE/USDC", "wallet:0xYourWallet"], (m) => {
  if (m.type === "update") console.log(m.topic, m.data);
}, { apiKey: process.env.AMPHORA_KEY }); // reconnects by itself

// later: s.subscribe(["status"]); s.close();`;

export default function StreamPage() {
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="st" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Developers · Live stream</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Live, without polling.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>One WebSocket for bots, dashboards and keepers. Subscribe to topics; each one sends a snapshot straight away and an update only when its data changes. Free; an <Link href="/developers">API key</Link> raises the limits.</p>
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Topics</div>
        {Object.entries(TOPIC_HELP).map(([k, v]) => <div key={k} style={{ fontSize: 14, lineHeight: 1.5 }}><code>{k}</code> · {v}</div>)}
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Connect</div>
        <pre style={pre}>{js}</pre>
        <div className="label">With the SDK</div>
        <pre style={pre}>{sdk}</pre>
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>
        <div className="label">Messages and limits</div>
        <div><code>hello</code> on connect, <code>subscribed</code> / <code>unsubscribed</code>, <code>update</code> with <code>topic</code>, <code>at</code> and <code>data</code> (the same JSON as the REST endpoint), <code>error</code>, a <code>ping</code> every 25 s, and <code>bye</code> before the connection&apos;s ~13-minute lifetime ends so you can reconnect.</div>
        <div>Without a key: {STREAM_LIMITS.anonymous.topics} topics and {STREAM_LIMITS.anonymous.wallets} wallet per connection. With a key: {STREAM_LIMITS.key.topics} topics and {STREAM_LIMITS.key.wallets} wallets. Rates and wallets refresh every 30 s, radar and status every 60 s. Prefer pushes to your server? Use <Link href="/webhooks">webhooks</Link>.</div>
      </div>
    </main>
  );
}
