"use client";
import { useState } from "react";

/** Snippet builder for the "Borrow via Amphora" card. */
export default function BorrowWidgetSnippet({ site }: { site: string }) {
  const [c, setC] = useState("HYPE"), [b, setB] = useState("USDC"), [theme, setTheme] = useState("light"), [lock, setLock] = useState(false), [ref, setRef] = useState("");
  const src = `${site}/embed/borrow?collateral=${c}&borrow=${b}&theme=${theme}${lock ? "&lock=1" : ""}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`;
  const code = `<iframe id="amphora-borrow" src="${src}" width="420" height="380" style="border:0;max-width:100%" title="Borrow via Amphora"></iframe>
<script>addEventListener("message",e=>{if(e.origin==="${site}"&&e.data?.type==="amphora:height")document.getElementById("amphora-borrow").height=e.data.height})</script>`;
  const [copied, setCopied] = useState(false);
  const sel: React.CSSProperties = { padding: "8px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18, alignItems: "start" }}>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select style={sel} value={c} onChange={(e) => setC(e.target.value)} aria-label="Collateral">{["HYPE", "kHYPE", "BTC", "ETH"].map((x) => <option key={x}>{x}</option>)}</select>
          <select style={sel} value={b} onChange={(e) => setB(e.target.value)} aria-label="Borrow">{["USDC", "USDT0", "feUSD"].map((x) => <option key={x}>{x}</option>)}</select>
          <select style={sel} value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme"><option>light</option><option>dark</option></select>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />Fix the pair (hide the pickers)</label>
        <input style={sel} placeholder="Your site name (optional, shows where users came from)" value={ref} onChange={(e) => setRef(e.target.value.slice(0, 40))} />
        <pre style={{ margin: 0, padding: 12, borderRadius: 12, background: "var(--surface-3)", fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{code}</pre>
        <button className="btn btn-dark" style={{ minHeight: 44 }} onClick={async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } }}>{copied ? "Copied" : "Copy code"}</button>
      </div>
      <iframe key={src} src={src.replace(site, "")} width="420" height="400" style={{ border: 0, maxWidth: "100%" }} title="Borrow widget preview" />
    </div>
  );
}
