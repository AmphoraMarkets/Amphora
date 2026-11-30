/** Fire-and-forget usage event; never blocks or breaks the UI. */
export function track(e: { type: "connect" | "tx" | "open"; address?: string; feature?: string; usd?: number }) {
  if (!e.address && e.type !== "open") return;
  try {
    const body = JSON.stringify(e);
    if (navigator.sendBeacon) navigator.sendBeacon("/api/event", new Blob([body], { type: "application/json" }));
    else fetch("/api/event", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {}
}

const opened = new Set<string>();
/** Count a tool being opened, once per page load, by its visible label ("Auto-protect" → auto-protect). No wallet is sent. */
export function trackOpen(label: string) {
  const tool = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  if (tool.length < 2 || opened.has(tool)) return;
  opened.add(tool);
  track({ type: "open", feature: tool });
}
