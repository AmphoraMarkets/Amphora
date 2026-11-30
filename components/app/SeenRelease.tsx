"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { LATEST_RELEASE } from "@/lib/changelog";

const KEY = "amphora:seen-release";
const read = () => { try { return Number(localStorage.getItem(KEY) ?? 0); } catch { return LATEST_RELEASE; } };

/** Marks the latest release as seen (rendered on /changelog). */
export default function SeenRelease() {
  useEffect(() => { try { localStorage.setItem(KEY, String(LATEST_RELEASE)); window.dispatchEvent(new Event("amphora-seen")); } catch { /* storage off */ } }, []);
  return null;
}

/** "What's new" link with a dot until the visitor opens the changelog. */
export function WhatsNew() {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const u = () => setFresh(read() < LATEST_RELEASE);
    u(); window.addEventListener("amphora-seen", u);
    return () => window.removeEventListener("amphora-seen", u);
  }, []);
  return (
    <Link prefetch={false} href="/changelog" aria-label={fresh ? "What's new (new updates)" : "What's new"} title="What's new" style={{ position: "relative", display: "grid", placeItems: "center", width: 40, height: 40, borderRadius: 999, textDecoration: "none", color: "var(--ink-2)", boxShadow: "inset 0 0 0 1.5px var(--line-2)" }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6 7 18.2l1.9-5.8L4 8.8h6.1z" /></svg>
      {fresh && <span style={{ position: "absolute", top: 7, right: 7, width: 9, height: 9, borderRadius: 999, background: "var(--aqua)", boxShadow: "0 0 0 2px var(--surface)" }} />}
    </Link>
  );
}
