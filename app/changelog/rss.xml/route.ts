import { CHANGELOG } from "@/lib/changelog";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function GET() {
  const items = CHANGELOG.map((r) => `<item><title>${esc(r.title)}</title><link>${SITE}/changelog#r${r.id}</link><guid>${SITE}/changelog#r${r.id}</guid><pubDate>${new Date(r.date + "T12:00:00Z").toUTCString()}</pubDate><description>${esc(r.items.join(" "))}</description></item>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Amphora — what's new</title><link>${SITE}/changelog</link><description>Amphora releases</description>${items}</channel></rss>`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
}
