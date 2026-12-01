"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { Notice } from "@/lib/notice";

const TONE = { info: ["var(--surface-2)", "var(--ink)"], warn: ["var(--warn-bg)", "var(--warn-fg)"], down: ["var(--err-bg)", "var(--err-fg)"] } as const;
const KEY = "amphora-notice-hidden";

/** Thin site-wide announcement from the team (or an automatic one while keepers are paused). Dismissable per notice. */
export default function NoticeBanner() {
  const [n, setN] = useState<Notice | null>(null);
  const embed = (usePathname() ?? "").startsWith("/embed");
  useEffect(() => {
    let stop = false;
    const load = () => fetch("/api/notice").then((r) => r.json()).then((j: { notice: Notice | null }) => {
      if (stop) return;
      let hidden = "";
      try { hidden = localStorage.getItem(KEY) ?? ""; } catch {}
      setN(j.notice && j.notice.id !== hidden ? j.notice : null);
    }).catch(() => {});
    const t = window.setTimeout(load, 1500);
    const iv = window.setInterval(load, 5 * 60_000);
    return () => { stop = true; clearTimeout(t); clearInterval(iv); };
  }, []);
  if (!n || embed) return null;
  const [bg, fg] = TONE[n.level];
  return (
    <div role={n.level === "info" ? "status" : "alert"} style={{ background: bg, color: fg, fontSize: 14, lineHeight: 1.45, padding: "8px 14px", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, position: "relative", zIndex: 30 }}>
      <span style={{ maxWidth: 900 }}>{n.text}{n.link && <> <a href={n.link} style={{ color: "inherit", fontWeight: 600 }}>Details</a></>}</span>
      {n.level !== "down" && (
        <button aria-label="Hide this announcement" onClick={() => { try { localStorage.setItem(KEY, n.id); } catch {} setN(null); }}
          style={{ flexShrink: 0, border: 0, background: "transparent", color: "inherit", cursor: "pointer", minWidth: 36, minHeight: 36, fontSize: 18 }}>×</button>
      )}
    </div>
  );
}
