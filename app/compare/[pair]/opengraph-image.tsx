import { pageImage, OG_SIZE } from "@/lib/ogPage";
import { LENDERS, PAIRS, compareData, parsePair } from "@/lib/compare";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Lender comparison on Amphora";
export function generateStaticParams() { return PAIRS.map((pair) => ({ pair })); }

export default async function Image({ params }: { params: Promise<{ pair: string }> }) {
  const p = parsePair((await params).pair);
  if (!p) return pageImage({ eyebrow: "Compare lenders", title: "Every HyperEVM lender." });
  const [a, b] = p;
  const d = await compareData().catch(() => null);
  const x = d?.[a].best.HYPE, y = d?.[b].best.HYPE;
  const open = [x?.open ? { id: a, q: x } : null, y?.open ? { id: b, q: y } : null].filter(Boolean) as { id: typeof a; q: NonNullable<typeof x> }[];
  const win = open.sort((m, n) => m.q.apy - n.q.apy)[0];
  return pageImage({
    eyebrow: "Compare lenders · live",
    title: `${LENDERS[a].name} vs ${LENDERS[b].name}`,
    accent: "vs",
    sub: "Borrow rates against HYPE, BTC and ETH, max LTV, liquidity and safety, side by side.",
    stat: win ? `${win.q.apy.toFixed(2)}%` : undefined,
    statLabel: win ? `Cheaper vs HYPE · ${LENDERS[win.id].name}` : undefined
  });
}
