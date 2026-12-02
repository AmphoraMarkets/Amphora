"use client";
import { useState } from "react";

export default function WidgetBuilder({ coins, site }: { coins: string[]; site: string }) {
  const [coin, setCoin] = useState(coins.includes("HYPE") ? "HYPE" : coins[0]);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [copied, setCopied] = useState<string | null>(null);
  const script = `<div data-amphora-coin="${coin}" data-theme="${theme}"></div>\n<script async src="${site}/widget.js"></script>`;
  const iframe = `<iframe src="${site}/embed/${coin}?theme=${theme}" title="Amphora safe LTV for ${coin}" style="border:0;width:100%;max-width:340px;height:178px;border-radius:18px" loading="lazy"></iframe>`;
  const copy = async (k: string, t: string) => { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(null), 1500); };
  const pill = (on: boolean): React.CSSProperties => ({ minHeight: 44, padding: "0 16px", borderRadius: 999, border: "1px solid var(--line)", background: on ? "var(--navy)" : "var(--surface)", color: on ? "var(--on-navy)" : "var(--ink)", fontWeight: 600, fontSize: 14, cursor: "pointer" });
  return (
    <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
      <div className="card" style={{ flex: "1 1 340px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <div className="label" style={{ marginBottom: 8 }}>Market</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {coins.map((c) => <button key={c} onClick={() => setCoin(c)} style={pill(c === coin)} aria-pressed={c === coin}>{c}</button>)}
          </div>
        </div>
        <div>
          <div className="label" style={{ marginBottom: 8 }}>Theme</div>
          <div style={{ display: "flex", gap: 8 }}>
            {(["light", "dark"] as const).map((t) => <button key={t} onClick={() => setTheme(t)} style={pill(t === theme)} aria-pressed={t === theme}>{t === "light" ? "Light" : "Dark"}</button>)}
          </div>
        </div>
        {[["script", "Script tag (recommended)", script], ["iframe", "Plain iframe", iframe]].map(([k, l, code]) => (
          <div key={k}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <span className="label">{l}</span>
              <button onClick={() => copy(k, code)} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>{copied === k ? "Copied" : "Copy"}</button>
            </div>
            <pre className="num" style={{ margin: 0, padding: "14px 16px", borderRadius: 14, background: "var(--navy-deep)", color: "#DDF5EF", fontSize: 12, lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{code}</pre>
          </div>
        ))}
      </div>
      <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Live preview</div>
        <div style={{ padding: 24, borderRadius: 24, background: theme === "dark" ? "#0B1426" : "repeating-conic-gradient(#F4F7F6 0 25%, #fff 0 50%) 0 0/20px 20px", border: "1px solid var(--line)" }}>
          <iframe key={coin + theme} src={`/embed/${coin}?theme=${theme}`} title={`Amphora safe LTV for ${coin}`} style={{ border: 0, width: "100%", maxWidth: 340, height: 178, borderRadius: 18, display: "block", margin: "0 auto" }} />
        </div>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>Updates every 15 seconds. Clicking the card opens the market on Amphora.</p>
      </div>
    </div>
  );
}
