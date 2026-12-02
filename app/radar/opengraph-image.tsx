import { pageImage, OG_SIZE } from "@/lib/ogPage";
import { radar } from "@/lib/radar";
import { within } from "@/lib/within";
import { usd } from "@/lib/format";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Liquidation radar for HyperEVM lending, by Amphora";

export default async function Image() {
  const r = await within(radar(), 45_000, null);
  const debt = r ? r.atRisk.reduce((a, x) => a + x.debtUsd, 0) : 0;
  return pageImage({ tone: "dark", eyebrow: "Public · every 5 minutes", title: "Liquidation radar.", accent: "radar", sub: r ? `${usd(debt, true)} of debt close to liquidation on HyperEVM.` : "Loans closest to liquidation on HyperEVM.", stat: r ? String(r.atRisk.length) : undefined, statLabel: "Loans at risk" });
}
