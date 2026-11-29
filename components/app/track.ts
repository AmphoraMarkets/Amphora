/** Fire-and-forget usage event; never blocks or breaks the UI. */
export function track(e: { type: "connect" | "tx"; address?: string; feature?: string; usd?: number }) {
  if (!e.address) return;
  try {
    const body = JSON.stringify(e);
    if (navigator.sendBeacon) navigator.sendBeacon("/api/event", new Blob([body], { type: "application/json" }));
    else fetch("/api/event", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {}
}
