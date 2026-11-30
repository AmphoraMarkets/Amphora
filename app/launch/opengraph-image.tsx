import { pageImage, OG_SIZE } from "@/lib/ogPage";
import { watchedContracts } from "@/lib/contractWatch";
import { pauseState } from "@/lib/killSwitch";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "What is live on Amphora";

export default async function Image() {
  const n = watchedContracts().length;
  const p = await pauseState().catch(() => null);
  return pageImage({ eyebrow: "Launch · Elysium · HyperEVM", title: "What's live.", accent: "live", sub: "Products, contracts, owners and the security review, read from the live deployment.", stat: n ? String(n) : p?.paused ? "Paused" : "Live", statLabel: n ? "Contracts live" : "Keepers" });
}
