"use client";
import { useEffect } from "react";

let sent = 0;
const seen = new Set<string>();
/** Report a browser error once per page load (at most 5 per load). Never throws. */
export function reportError(msg: string, src?: string) {
  try {
    if (!msg || sent >= 5 || seen.has(msg)) return;
    // Noise from extensions and wallets' injected scripts, not Amphora's code.
    if (/ResizeObserver loop|chrome-extension:|moz-extension:|safari-extension:|^Script error\.?$/i.test(`${msg} ${src ?? ""}`)) return;
    seen.add(msg); sent++;
    const body = JSON.stringify({ msg: msg.slice(0, 500), path: location.pathname, src, mobile: matchMedia("(max-width: 700px)").matches });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/client-error", new Blob([body], { type: "application/json" }));
    else fetch("/api/client-error", { method: "POST", body, keepalive: true }).catch(() => {});
  } catch { /* ignore */ }
}

/** Catches uncaught errors and rejected promises in the browser and reports them. */
export default function ErrorReporter() {
  useEffect(() => {
    const onErr = (e: ErrorEvent) => reportError(e.message || String(e.error ?? ""), e.filename ? `${e.filename}:${e.lineno}` : undefined);
    const onRej = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string; name?: string } | string | undefined;
      const m = typeof r === "string" ? r : r?.message ?? "";
      // A user closing their wallet prompt is not an error.
      if (/user rejected|user denied|rejected the request/i.test(m)) return;
      reportError(`Unhandled: ${m || (typeof r === "object" ? r?.name : "") || "rejection"}`);
    };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);
  return null;
}
