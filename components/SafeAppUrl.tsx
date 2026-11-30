"use client";
import { useEffect, useState } from "react";

/** The address to paste into Safe{Wallet} as a custom app, with a copy button. */
export function SafeAppUrl() {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(`${window.location.origin}/app`), []);
  return (
    <div className="card" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <div style={{ flex: 1, minWidth: 200 }}><div className="label">Custom Safe App address</div><code className="num" style={{ fontSize: 15 }}>{url || "…/app"}</code></div>
      <button className="btn btn-dark" style={{ minHeight: 44 }} onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}
