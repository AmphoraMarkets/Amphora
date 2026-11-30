import { grades } from "@/lib/grades";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const COL = { A: "#0f8a74", B: "#2463c7", C: "#b7791f", D: "#c2412d" } as const;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
// Rough width of 11px Verdana-like text, enough for a shields-style badge.
const w = (s: string) => Math.round([...s].reduce((a, c) => a + (/[A-Z0-9]/.test(c) ? 7.4 : /[ .,·]/.test(c) ? 3.6 : 6.3), 0)) + 14;

/**
 * Live safety-grade badge (SVG) for a lender, Morpho market or vault: /api/badge/hyperlend,
 * /api/badge/morpho:0x…, /api/badge/vault:0x…. ?style=flat|plain. Updated every 10 minutes.
 */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const key = decodeURIComponent((await params).key).replace(/\.svg$/, "").toLowerCase();
  const g = (await grades().catch(() => [])).find((x) => x.key.toLowerCase() === key);
  const left = "Amphora safety", right = g ? `${g.grade} · ${Math.round(g.score * 100)}` : "n/a";
  const lw = w(left), rw = w(right), W = lw + rw;
  const color = g ? COL[g.grade] : "#8a94a6";
  const title = g ? `${g.name}: Amphora safety grade ${g.grade} (score ${Math.round(g.score * 100)})` : "Not graded by Amphora";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="20" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-opacity=".08"/></linearGradient><clipPath id="r"><rect width="${W}" height="20" rx="4" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#14213D"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/><rect width="${W}" height="20" fill="url(#s)"/></g><g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14">${left}</text><text x="${lw + rw / 2}" y="14" font-weight="bold">${esc(right)}</text></g></svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, s-maxage=600, stale-while-revalidate=3600", "access-control-allow-origin": "*" } });
}
