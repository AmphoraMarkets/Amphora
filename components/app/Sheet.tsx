"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";
import type { Step } from "./useSteps";
import { helpAnchor } from "@/lib/helpErrors";

/** Centered modal rendered at the document root (outside the page-transition transform). */
export function Sheet({ title, onClose, locked, children }: { title: string; onClose: () => void; locked?: boolean; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  if (!mounted) return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget && !locked) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(11,20,38,0.45)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div className="card rise" style={{ background: "var(--surface)", width: "100%", maxWidth: 480, display: "flex", flexDirection: "column", gap: 14, maxHeight: "88vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 18, fontWeight: 600 }}>{title}</div>
          <button onClick={onClose} disabled={locked} aria-label="Close" style={{ width: 44, height: 44, border: 0, borderRadius: 999, background: "var(--surface-2)", cursor: "pointer", fontSize: 20 }}>×</button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

const dot = (s: Step["state"]) => ({ idle: "#DDE5E3", active: "#F2B544", done: "#22B39A", skip: "#B8C4C1", error: "#E0704F" })[s];

export function StepList({ steps, explorer = "https://hyperevmscan.io/tx/" }: { steps: Step[]; explorer?: string }) {
  if (!steps.length) return null;
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      {steps.map((s) => (
        <li key={s.key} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
          <span aria-hidden style={{ width: 12, height: 12, borderRadius: 6, background: dot(s.state), boxShadow: s.state === "active" ? "0 0 0 5px rgba(242,181,68,0.25)" : "none", transition: "all .3s" }} />
          <span style={{ flexGrow: 1, color: s.state === "skip" ? "var(--muted)" : "var(--ink)" }}>{s.label}{s.state === "skip" ? " (not needed)" : ""}
            {s.preview && s.state !== "skip" && <span className="num" style={{ display: "block", fontSize: 12, color: "var(--ink-2)" }}>{s.preview}</span>}</span>
          {s.hash && <a href={`${explorer}${s.hash}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "var(--aqua-deep)", display: "inline-flex", alignItems: "center", gap: 4, minHeight: 32 }}>Tx <Icon name="ext" size={12} /></a>}
        </li>
      ))}
    </ol>
  );
}

export function Notice({ tone, children }: { tone: "error" | "ok" | "warn"; children: React.ReactNode }) {
  const c = { error: ["var(--err-bg)", "var(--err-fg)"], ok: ["var(--ok-bg)", "var(--ok-fg)"], warn: ["var(--warn-bg)", "var(--warn-fg)"] }[tone];
  // Error text gets a link to the help-center entry that explains it.
  const anchor = tone === "error" && typeof children === "string" ? helpAnchor(children) : null;
  return (
    <div style={{ background: c[0], color: c[1], borderRadius: 14, padding: "10px 12px", fontSize: 13, lineHeight: 1.5 }}>
      {children}
      {anchor && <> <a href={`/help#${anchor}`} target="_blank" rel="noopener" style={{ color: "inherit", fontWeight: 700, whiteSpace: "nowrap" }}>What this means →</a></>}
    </div>
  );
}
