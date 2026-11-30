"use client";
import { useEffect } from "react";
import Link from "next/link";
import { Mark } from "@/components/Mark";
import { reportError } from "@/components/ErrorReporter";

/** Shown when a page crashes while rendering. The error is reported; funds are never affected by a page error. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { reportError(`Render: ${error.message || "error"}${error.digest ? ` (${error.digest})` : ""}`); }, [error]);
  return (
    <div style={{ minHeight: "70vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center" }}>
      <Mark size={90} id="er" level={40} title="Something spilled" />
      <div className="label">Page error</div>
      <h1 className="serif" style={{ margin: 0, fontSize: "clamp(36px, 6vw, 56px)", lineHeight: 1.05 }}>Something went wrong here.</h1>
      <p style={{ margin: 0, maxWidth: 460, fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>This page hit an error and we have been told about it. Your loans and deposits are on-chain and not affected. Try again, or check <Link href="/status">status</Link>.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
        <button onClick={reset} className="btn btn-dark">Try again</button>
        <Link prefetch={false} href="/app" className="btn btn-ghost">Back to the app</Link>
      </div>
    </div>
  );
}
