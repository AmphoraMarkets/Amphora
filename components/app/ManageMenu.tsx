"use client";
import { Children, isValidElement, useState } from "react";
import { Icon } from "../Icon";
import { trackOpen } from "./track";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";

type Group = { title: string; hint: string; items: React.ReactNode[] };

/**
 * One "More actions" control per loan instead of a wall of links: the loan's tools grouped by intent
 * (Protect, Move, Automate, Close), collapsed until opened. Empty groups are hidden.
 */
export default function ManageMenu({ groups }: { groups: Group[] }) {
  const [open, setOpen] = useState(false);
  const { address } = useAccount();
  const limits = useQuery({ queryKey: ["keeper-limits", address], enabled: open, staleTime: 5 * 60_000, queryFn: async () => (await (await fetch(`/api/keeper-limits${address ? `?user=${address}` : ""}`)).json()) as { paused?: boolean; maxUsd?: number | null; canary?: boolean; allowed?: boolean } });
  const locked = !!limits.data?.canary && !limits.data.allowed;
  const live = groups.map((g) => ({ ...g, items: Children.toArray(g.items).filter((x) => isValidElement(x)) })).filter((g) => g.items.length);
  if (!live.length) return null;
  const n = live.reduce((a, g) => a + g.items.length, 0);
  return (
    <div data-tour="manage" style={{ borderRadius: 14, background: open ? "var(--surface-2)" : "transparent", transition: "background .2s" }}>
      <button onClick={() => { if (!open) trackOpen("manage-menu"); setOpen(!open); }} aria-expanded={open} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, border: 0, background: open ? "transparent" : "var(--surface-2)", borderRadius: 14, padding: "10px 12px", cursor: "pointer", color: "var(--ink)", fontWeight: 600, fontSize: 14 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Icon name="lock" size={15} />Protect, move, automate or close</span>
        <span style={{ fontSize: 12, color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: 6 }}>{n} tools<span aria-hidden style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }}>▾</span></span>
      </button>
      {open && (limits.data?.paused || limits.data?.maxUsd) && (
        <div role="note" style={{ margin: "4px 12px 0", padding: "8px 10px", borderRadius: 10, background: "var(--warn-bg)", color: "var(--warn-fg)", fontSize: 12, lineHeight: 1.5 }}>
          {limits.data.paused ? "Automation is paused right now: keepers are checking positions but not acting. Your own buttons work as usual." : `Launch period: automation acts on positions up to $${limits.data.maxUsd!.toLocaleString("en-US")}. Bigger positions keep their alerts but need your own action.`}
        </div>
      )}
      {open && locked && (
        <div role="note" style={{ margin: "4px 12px 12px", padding: "10px 12px", borderRadius: 10, background: "var(--surface)", fontSize: 13, lineHeight: 1.55, color: "var(--ink-2)" }}>
          These tools are in a short private test with the team&apos;s own wallets before they open to everyone. Your loan is unaffected; alerts keep working.
        </div>
      )}
      {open && !locked && (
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
