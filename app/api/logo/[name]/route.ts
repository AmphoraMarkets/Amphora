import { unstable_cache } from "next/cache";

/**
 * Logos Amphora does not bundle, fetched once and cached for a day:
 *  - a Hyperliquid coin ("ENA", "PUMP") → Hyperliquid's own coin icon
 *  - a curator or one of its vaults ("Gauntlet", "K3 USDC") → the curator image from the Morpho API
 * Only image responses from those hosts are passed through; anything else is a 404 and the page keeps its monogram.
 */
export const revalidate = 86400;
const MAX = 300_000;
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(hyperliquid\.xyz|morpho\.org|morpho\.xyz)\//i;

const curatorImages = unstable_cache(async (): Promise<{ name: string; image: string }[]> => {
  const query = `{ curators(first: 200) { items { name image } } }`;
  const r = await fetch("https://blue-api.morpho.org/graphql", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }) });
  const j = await r.json().catch(() => null) as { data?: { curators?: { items?: { name: string; image: string | null }[] } } } | null;
  return (j?.data?.curators?.items ?? []).filter((c): c is { name: string; image: string } => !!c.name && !!c.image);
}, ["curator-images-v1"], { revalidate: 86400 });

async function pass(url: string) {
  if (!ALLOWED.test(url)) return null;
  const r = await fetch(url, { next: { revalidate: 86400 } }).catch(() => null);
  const type = r?.headers.get("content-type") ?? "";
  if (!r || !r.ok || !type.startsWith("image/")) return null;
  const buf = await r.arrayBuffer();
  if (buf.byteLength > MAX) return null;
  return new Response(buf, { headers: { "content-type": type, "cache-control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const name = decodeURIComponent((await params).name).trim().slice(0, 80);
  if (/^[A-Za-z0-9]{2,10}$/.test(name)) {
    const coin = await pass(`https://app.hyperliquid.xyz/coins/${name.toUpperCase()}.svg`);
    if (coin) return coin;
  }
  const list = await curatorImages().catch(() => []);
  const lower = name.toLowerCase();
  // Exact name, a vault named after its curator ("Gauntlet USDC"), or the same first word ("K3 USDC" → "K3 Capital").
  const first = lower.split(/\s+/)[0];
  const hit = list.filter((c) => lower === c.name.toLowerCase() || lower.startsWith(c.name.toLowerCase() + " ")).sort((a, b) => b.name.length - a.name.length)[0]
    ?? (first.length >= 2 ? list.find((c) => c.name.toLowerCase().split(/\s+/)[0] === first) : undefined);
  if (hit) { const img = await pass(hit.image); if (img) return img; }
  return new Response("no logo", { status: 404, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } });
}
