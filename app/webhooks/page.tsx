import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { WebhookForm } from "@/components/WebhookForm";
import { EVENTS } from "@/lib/webhooks";

export const metadata: Metadata = {
  title: "Webhooks",
  description: "Get Amphora events pushed to your app: wallet health, liquidations, oracle alerts, lender parameter changes and incidents on HyperEVM, signed with HMAC-SHA256.",
  alternates: { canonical: "/webhooks" }
};

const pre: React.CSSProperties = { margin: 0, padding: 14, borderRadius: 12, background: "var(--surface-3)", fontSize: 12.5, lineHeight: 1.55, overflowX: "auto" };

export default function Webhooks() {
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="wh" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Developers · Webhooks</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Events, pushed to you.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Instead of polling the API, register an HTTPS endpoint and Amphora POSTs a signed JSON body when something happens. Free, no key needed.</p>
      </div>
      <WebhookForm />
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="label">Events</div>
        {Object.entries(EVENTS).map(([k, v]) => <div key={k} style={{ fontSize: 14, lineHeight: 1.5 }}><code>{k}</code> · {v}</div>)}
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">API</div>
        <pre style={pre}>{`curl -X POST https://amphora-seven.vercel.app/api/v1/webhooks \\
  -H 'content-type: application/json' \\
  -d '{"url":"https://your-app.com/amphora","events":["liquidation","position.health"],
       "wallet":"0xYourWallet","hf":1.2,"minUsd":25000,"protocols":["morpho","felix"]}'
# → 201 { "hook": { "id": "wh_…" }, "token": "whtok_…", "signingSecret": "whsec_…" }

GET    /api/v1/webhooks/{id}        Authorization: Bearer whtok_…   settings + delivery stats
POST   /api/v1/webhooks/{id}/test   Authorization: Bearer whtok_…   send a ping now
DELETE /api/v1/webhooks/{id}        Authorization: Bearer whtok_…   remove`}</pre>
        <div className="label">Delivery</div>
        <pre style={pre}>{`POST https://your-app.com/amphora
x-amphora-event: liquidation
x-amphora-signature: t=1796000000,v1=5f1c…

{ "id": "evt_…", "type": "liquidation", "at": 1796000000123,
  "data": { "protocol": "Morpho", "market": "WHYPE/USDC", "borrower": "0x…", "repaidUsd": 48210.5, "time": 1795999800000, "tx": "0x…" } }`}</pre>
        <div className="label">Verify (Node)</div>
        <pre style={pre}>{`import { createHmac, timingSafeEqual } from "node:crypto";
function verify(rawBody, header, signingSecret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // reject replays older than 5 minutes
  const want = createHmac("sha256", signingSecret).update(\`\${t}.\${rawBody}\`).digest("hex");
  return timingSafeEqual(Buffer.from(want), Buffer.from(v1));
}`}</pre>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", lineHeight: 1.6 }}>Answer with any 2xx within 5 seconds. Redirects are not followed. After 20 failed deliveries in a row the webhook is paused; a successful test resumes it. Each event is sent once; <code>position.health</code> repeats at most hourly while the loan stays below your line. Endpoints must be public HTTPS hosts.</p>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/docs">API docs</Link> · <Link href="/status">Status</Link></p>
    </main>
  );
}
