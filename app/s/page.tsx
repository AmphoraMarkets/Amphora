import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import ShareActions from "@/components/ShareActions";
import { SITE } from "@/lib/site";

type SP = Promise<Record<string, string | undefined>>;

const planQs = (sp: Record<string, string | undefined>) => new URLSearchParams({ collateral: sp.collateral ?? "HYPE", borrow: sp.borrow ?? "USDC", amount: sp.amount ?? "100", ltv: sp.ltv ?? "35" }).toString();

function cardUrl(sp: Record<string, string | undefined>) {
  if (sp.t === "plan") return `/api/card?t=plan&${planQs(sp)}`;
  if (sp.t === "daily") return `/api/card?t=daily&d=${new Date().toISOString().slice(0, 10)}`;
  if (sp.t === "pnl" && sp.user) return `/api/card?t=pnl&user=${encodeURIComponent(sp.user)}&days=${encodeURIComponent(sp.days ?? "30")}`;
  return `/api/card?t=market&coin=${encodeURIComponent(sp.coin ?? "HYPE")}`;
}
function blurb(sp: Record<string, string | undefined>) {
  if (sp.t === "daily") return "Cheapest place to borrow against HYPE, BTC and ETH on HyperEVM today, and the loans closest to liquidation. Live on Amphora.";
  if (sp.t === "plan") return `Borrowing against ${sp.amount ?? 100} ${sp.collateral ?? "HYPE"} at ${sp.ltv ?? 35}% LTV: every lender compared live, limits from real order-book depth. Plan it on Amphora.`;
  return sp.t === "pnl" ? `My last ${sp.days ?? 30} days on Hyperliquid, tracked on Amphora.` : `${(sp.coin ?? "HYPE").toUpperCase()} safe LTV right now, measured from live order-book depth on Amphora.`;
}

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const img = `${SITE}${cardUrl(sp)}`;
  return {
    title: sp.t === "daily" ? "HyperEVM credit today" : sp.t === "plan" ? `Borrow plan: ${sp.amount ?? 100} ${sp.collateral ?? "HYPE"}` : sp.t === "pnl" ? "Shared result" : `${(sp.coin ?? "HYPE").toUpperCase()} safe LTV`,
    description: blurb(sp),
    robots: { index: false },
    openGraph: { images: [{ url: img, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", images: [img] }
  };
}

/** Landing page for a shared card: shows the image, lets the owner post or download it, invites others in. */
export default async function SharePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const img = cardUrl(sp);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v != null) as [string, string][]).toString();
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", gap: 20, padding: "28px 16px 60px" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={img} alt={blurb(sp)} width={1200} height={630} style={{ width: "100%", maxWidth: 760, height: "auto", borderRadius: 22, boxShadow: "0 20px 50px rgba(14,27,46,0.25)" }} />
      <ShareActions text={blurb(sp)} url={`${SITE}/s?${qs}`} image={img} />
      {sp.t === "plan"
        ? <Link prefetch={false} href={`/app/borrow?${planQs(sp)}`} className="btn btn-dark" style={{ minHeight: 50 }}>Open this plan <Icon name="arrow" size={16} /></Link>
        : <Link prefetch={false} href="/app/start" className="btn btn-dark" style={{ minHeight: 50 }}>Try Amphora <Icon name="arrow" size={16} /></Link>}
    </div>
  );
}
