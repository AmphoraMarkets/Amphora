"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";

const Panel = dynamic(() => import("./QuickSearchPanel"), { ssr: false });

/** Search button for the app bar; ⌘K / Ctrl+K or "/" opens it from anywhere in the app. */
export default function QuickSearch() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const close = () => { setOpen(false); btn.current?.focus(); };
  return (
    <>
      <button ref={btn} onClick={() => setOpen(true)} aria-label="Search (⌘K)" title="Search (⌘K)"
        style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 999, border: 0, cursor: "pointer", display: "grid", placeItems: "center", background: "transparent", color: "var(--ink-2)", boxShadow: "inset 0 0 0 1.5px var(--line-2)" }}>
        <Icon name="search" size={17} />
      </button>
      {/* Portal: the app bar's backdrop blur would otherwise trap the fixed overlay inside the bar. */}
      {open && createPortal(<Panel onClose={close} />, document.body)}
    </>
  );
}
