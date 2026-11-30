"use client";
import { useEffect } from "react";

/** Last-resort error screen when the root layout itself fails. Plain HTML, no app styles. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    try {
      const body = JSON.stringify({ msg: `Root: ${error.message || "error"}${error.digest ? ` (${error.digest})` : ""}`, path: location.pathname });
      navigator.sendBeacon?.("/api/client-error", new Blob([body], { type: "application/json" }));
    } catch { /* ignore */ }
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", background: "#F7FAFA", color: "#0A1222" }}>
        <div>
          <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, letterSpacing: "0.2em", textTransform: "uppercase", color: "#4a5568", marginBottom: 12 }}>Error</div>
          <h1 style={{ fontSize: 40, fontWeight: 760, letterSpacing: "-0.045em", lineHeight: 1, margin: "0 0 12px" }}>Amphora hit an error.</h1>
          <p style={{ margin: "0 0 18px", color: "#4a5568" }}>We have been told about it. Your positions are on-chain and not affected.</p>
          <button onClick={reset} style={{ padding: "12px 22px", borderRadius: 999, border: 0, background: "#0A1222", color: "#fff", fontSize: 15, cursor: "pointer" }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
