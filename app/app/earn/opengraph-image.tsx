import { pageImage, OG_SIZE } from "@/lib/ogPage";
import { lendOffers } from "@/lib/lend";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Earn on HyperEVM from your own wallet, on Amphora";

export default async function Image() {
  const offers = await lendOffers("USDC").catch(() => []);
  const best = offers.find((o) => o.open && o.kind === "pool" && o.tvlUsd >= 1_000_000);
  return pageImage({ tone: "dark", eyebrow: "Earn · from your own wallet", title: "Real yield, compared live.", accent: "yield", sub: "Staking, lending, fixed yield and curated vaults side by side.", stat: best ? `${best.apy.toFixed(2)}%` : undefined, statLabel: best ? `Best USDC · ${best.name.length > 18 ? best.name.slice(0, 17) + "…" : best.name}` : undefined });
}
