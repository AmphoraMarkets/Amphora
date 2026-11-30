import { statusHistory } from "@/lib/status";
import { SITE } from "@/lib/site";

export const revalidate = 300;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const utc = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** Incidents as RSS: ongoing ones first, then the recent history (newest first). */
export async function GET() {
  const { open, history } = await statusHistory();
  const items = [...open.map((i) => ({ ...i, live: true })), ...history.map((i) => ({ ...i, live: false }))].map((i) => {
    const title = i.live ? `Ongoing: ${i.name} is down` : `Resolved: ${i.name}`;
    const body = i.live ? `Down since ${utc(i.from)}. ${i.detail}` : `Down from ${utc(i.from)} to ${utc(i.to!)}. ${i.detail}`;
    const id = `${SITE}/status#${i.id}-${i.from}${i.live ? "" : `-${i.to}`}`;
    return `<item><title>${esc(title)}</title><link>${SITE}/status</link><guid isPermaLink="false">${esc(id)}</guid><pubDate>${new Date(i.live ? i.from : i.to!).toUTCString()}</pubDate><description>${esc(body)}</description></item>`;
  }).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Amphora status</title><link>${SITE}/status</link><description>Amphora incidents and recoveries</description>${items}</channel></rss>`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
}
