"use client";
import { useState, type CSSProperties } from "react";

/** A code block with a copy button in its top-right corner. */
export function CopyCode({ text, style, className, dark = true }: { text: string; style?: CSSProperties; className?: string; dark?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* clipboard blocked: the text stays selectable */ }
  };
  return (
    <div style={{ position: "relative" }}>
      {/* One-line snippets (URLs, commands) wrap so the button never hides the end of the line on a phone. */}
      <pre className={className} tabIndex={text.includes("\n") ? 0 : undefined} style={{ ...style, paddingRight: 100, ...(text.includes("\n") ? {} : { whiteSpace: "pre-wrap", overflowWrap: "anywhere" }) }}>{text}</pre>
      <button
        type="button"
        onClick={copy}
        aria-label={done ? "Copied" : "Copy code"}
        style={{
          position: "absolute", top: 8, right: 8, minHeight: 30, padding: "0 10px", borderRadius: 8, cursor: "pointer",
          display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, fontFamily: "var(--sans)",
          border: dark ? "1px solid rgba(255,255,255,0.16)" : "1px solid var(--line)",
          background: dark ? "#1c2731" : "var(--surface)", boxShadow: "0 0 0 6px var(--code-bg, #0f1a33)", color: dark ? (done ? "#7BE3CB" : "#DDF5EF") : (done ? "var(--ok-fg)" : "var(--ink-2)")
        }}
      >
        {done ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="M5 12l5 5L20 7" /></svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
        )}
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
