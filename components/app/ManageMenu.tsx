"use client";
import { Children, isValidElement, useState } from "react";
import { Icon } from "../Icon";
import { trackOpen } from "./track";

type Group = { title: string; hint: string; items: React.ReactNode[] };

/**
 * One "More actions" control per loan instead of a wall of links: the loan's tools grouped by intent
 * (Protect, Move, Automate, Close), collapsed until opened. Empty groups are hidden.
 */
export default function ManageMenu({ groups }: { groups: Group[] }) {
  const [open, setOpen] = useState(false);
  const live = groups.map((g) => ({ ...g, items: Children.toArray(g.items).filter((x) => isValidElement(x)) })).filter((g) => g.items.length);
  if (!live.length) return null;
  const n = live.reduce((a, g) => a + g.items.length, 0);
  return (
    <div data-tour="manage" style={{ borderRadius: 14, background: open ? "var(--surface-2)" : "transparent", transition: "background .2s" }}>
      <button onClick={() => { if (!open) trackOpen("manage-menu"); setOpen(!open); }} aria-expanded={open} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, border: 0, background: open ? "transparent" : "var(--surface-2)", borderRadius: 14, padding: "10px 12px", cursor: "pointer", color: "var(--ink)", fontWeight: 600, fontSize: 14 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Icon name="lock" size={15} />Protect, move, automate or close</span>
        <span style={{ fontSize: 12, color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: 6 }}>{n} tools<span aria-hidden style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }}>▾</span></span>
      </button>
      {open && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, padding: "4px 12px 12px" }}>
          {live.map((g) => (
            <div key={g.title} style={{ display: "flex", flexDirection: "column", gap: 2 }} onClickCapture={(e) => { const b = (e.target as HTMLElement).closest("button, a, summary"); const t = b?.textContent?.trim(); if (t) trackOpen(`${g.title}-${t.split(/[·(]/)[0]}`); }}>
              <div className="label" style={{ fontSize: 11 }}>{g.title}</div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>{g.hint}</div>
              {g.items}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
