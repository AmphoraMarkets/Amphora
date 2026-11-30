import { pageImage, OG_SIZE } from "@/lib/ogPage";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Amphora security";

export default function Image() {
  return pageImage({ tone: "dark", eyebrow: "Security", title: "Your keys. Your collateral.", accent: "collateral", sub: "Non-custodial routing, guarded contracts, 240 tests and every finding reviewed.", stat: "240", statLabel: "Contract tests" });
}
