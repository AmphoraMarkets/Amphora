"use client";
import { useEffect, useState } from "react";
import { Mark } from "@/components/Mark";

const EXPLORER = "https://elysium.kinetiq.xyz/explorer/token/";

/** The $AMPHORA contract address with copy. Shows nothing until the token exists; it finds itself after launch. */
export default function TokenCA({ tone = "page" }: { tone?: "page" | "foot" }) {
  const [ca, setCa] = useState<{ address: string; symbol: string } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // Keeps asking until the address exists: every 10 s after a failed request, every 60 s before launch.
    let live = true; let timer: ReturnType<typeof setTimeout>;
    const load = () => fetch("/api/token-ca")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { if (!live) return; if (j?.address) setCa(j); else timer = setTimeout(load, 60_000); })
      .catch(() => { if (live) timer = setTimeout(load, 10_000); });
    load();
    return () => { live = false; clearTimeout(timer); };
  }, []);
  if (!ca) return null;
  const foot = tone === "foot";
  const fg = foot ? "#fff" : "var(--ink)";
  const soft = foot ? "rgba(255,255,255,0.62)" : "var(--muted)";
  const line = foot ? "rgba(255,255,255,0.18)" : "var(--line)";
  const copy = () => { navigator.clipboard?.writeText(ca.address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); };
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "6px 6px 6px 12px", border: `1px solid ${line}`, borderRadius: 10, maxWidth: "100%", color: fg }}>
      <span style={{ flexShrink: 0, display: "inline-flex" }}><Mark size={16} id={`ca-${tone}`} /></span>
      <span style={{ fontSize: 13, fontWeight: 650, whiteSpace: "nowrap" }}>${ca.symbol.replace(/^\$/, "")}</span>
      <span style={{ fontSize: 12, color: soft, whiteSpace: "nowrap" }}>CA</span>
      <code className="num" title={ca.address} style={{ fontSize: 13, color: fg, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flexShrink: foot ? 0 : 1 }}>
        {foot ? <>{ca.address.slice(0, 6)}…{ca.address.slice(-4)}</> : <><span className="hide-sm">{ca.address}</span><span className="show-sm">{ca.address.slice(0, 6)}…{ca.address.slice(-4)}</span></>}
      </code>
      <button type="button" onClick={copy} aria-label="Copy contract address" style={{ minHeight: 32, padding: "0 12px", borderRadius: 7, border: `1px solid ${line}`, background: "transparent", color: fg, fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>{copied ? "Copied" : "Copy"}</button>
      <a href={EXPLORER + ca.address} target="_blank" rel="noopener" aria-label="View on the Elysium explorer" style={{ minHeight: 32, minWidth: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 7, border: `1px solid ${line}`, color: fg }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
      </a>
    </div>
  );
}
