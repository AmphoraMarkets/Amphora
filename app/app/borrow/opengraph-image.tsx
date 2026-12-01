import { pageImage, OG_SIZE } from "@/lib/ogPage";
import { SITE } from "@/lib/site";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Borrow against HYPE at the best live rate, on Amphora";

export default async function Image() {
  const r = await fetch(`${SITE}/api/rates?collateral=HYPE&borrow=USDC`, { next: { revalidate: 300 } }).then((x) => x.json()).catch(() => null) as { quotes?: { lender: { name: string }; borrowApy: number; open?: boolean }[] } | null;
  const best = r?.quotes?.filter((q) => q.open !== false).sort((a, b) => a.borrowApy - b.borrowApy)[0];
  return pageImage({ eyebrow: "Borrow · HYPE, kHYPE, BTC, ETH", title: "Every lender raced. The cheapest wins.", accent: "cheapest", sub: "Limits from real HyperCore order-book depth. Signed from your own wallet.", stat: best ? `${best.borrowApy.toFixed(2)}%` : undefined, statLabel: best ? `Best now · ${best.lender.name}` : undefined });
}
