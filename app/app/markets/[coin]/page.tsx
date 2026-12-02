import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadCoin } from "@/lib/riskdata";
import { fundingHistory } from "@/lib/hl";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { Stat, TierPill } from "@/components/app/ui";
import { pct, usd } from "@/lib/format";
import DepthLadder from "@/components/app/DepthLadder";
import LtvHistory from "@/components/app/LtvHistory";

export const revalidate = 15;

export async function generateMetadata({ params }: { params: Promise<{ coin: string }> }): Promise<Metadata> {
  const coin = decodeURIComponent((await params).coin).toUpperCase();
  const r = await loadCoin(coin).catch(() => null);
  const ltv = r?.safeLtv ? `${Math.round(r.safeLtv * 100)}%` : "not borrowable";
  const description = `${coin} safe LTV right now: ${ltv}. Live order-book depth, liquidity tier, funding and 24h safe-LTV history on Amphora.`;
  return { title: `${coin} safe LTV and depth`, description, alternates: { canonical: `/app/markets/${coin}` }, openGraph: { title: `${coin} · Amphora`, description, images: [{ url: `/api/card?t=market&coin=${encodeURIComponent(coin)}`, width: 1200, height: 630 }] }, twitter: { card: "summary_large_image", images: [`/api/card?t=market&coin=${encodeURIComponent(coin)}`] } };
}

export default async function CoinPage({ params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const r = await loadCoin(decodeURIComponent(coin)).catch(() => null);
  if (!r) notFound();
  const hist = await fundingHistory(r.coin, Date.now() - 7 * 864e5).catch(() => []);
  const avg7 = hist.length ? (hist.reduce((s, h) => s + Number(h.fundingRate), 0) / hist.length) * 24 * 365 : NaN;
  const pts = hist.slice(-120).map((h) => Number(h.fundingRate));
  const lo = Math.min(...pts, 0), hi = Math.max(...pts, 0.00001);
  const path = pts.map((v, i) => `${i ? "L" : "M"}${(i / Math.max(1, pts.length - 1)) * 300} ${110 - ((v - lo) / (hi - lo || 1)) * 100}`).join(" ");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Link prefetch={false} href="/app/markets" style={{ display: "inline-flex", alignSelf: "flex-start", alignItems: "center", gap: 6, minHeight: 44, color: "var(--ink-2)", textDecoration: "none", fontWeight: 500 }}><Icon name="back" size={18} />Markets</Link>
      <div className="rise" style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <Logo name={r.coin === "HYPE" ? "HYPE" : r.coin} size={52} />
        <div style={{ flexGrow: 1 }}>
          <h1 className="serif" style={{ margin: 0, fontSize: 28, lineHeight: 1.1 }}>{r.coin}</h1>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>HyperCore order book · perp</div>
        </div>
        <TierPill tier={r.tier} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 14 }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <div className="num" style={{ fontSize: 32, fontWeight: 600 }}>{usd(r.mid)}</div>
            <div className="num" style={{ fontSize: 14, fontWeight: 600, color: r.change24h >= 0 ? "var(--aqua-deep)" : "var(--err-fg)" }}>{r.change24h >= 0 ? "+" : ""}{pct(r.change24h)} 24h</div>
          </div>
          <div className="label">Funding · last 7 days</div>
          <div style={{ position: "relative", height: 130, borderRadius: 16, background: "linear-gradient(180deg, #F4FBF9, #fff)", overflow: "hidden" }}>
            <div aria-hidden style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(rgba(20,33,61,0.06) 1px, transparent 1px)", backgroundSize: "100% 32px" }} />
            {pts.length > 1 && (
              <svg viewBox="0 0 300 120" width="100%" height="130" preserveAspectRatio="none" role="img" aria-label="Hourly funding rate over the last 7 days" style={{ position: "absolute", inset: 0 }}>
                <path d={path} fill="none" stroke="#22B39A" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
          </div>
        </div>
        <div className="card"><LtvHistory coin={r.coin} current={r.safeLtv} /></div>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><div className="label">Order-book depth</div><span style={{ fontSize: 12, color: "var(--muted)" }}>live</span></div>
          <DepthLadder coin={r.coin} initial={r.depth} />
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <Stat label="Safe LTV" value={r.safeLtv ? pct(r.safeLtv, 0) : "Not borrowable"} />
        <Stat label="Liquidation at" value={r.liqThreshold ? pct(r.liqThreshold, 0) : "—"} />
        <Stat label="Depth at −2%" value={usd(r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0, true)} />
        <Stat label="Spread" value={`${r.spreadBps.toFixed(1)} bps`} />
        <Stat label="Funding now (APR)" value={pct(r.fundingApr)} tone="aqua" />
        <Stat label="Funding 7d avg (APR)" value={pct(avg7)} tone="aqua" />
        <Stat label="24h volume" value={usd(r.dayVolumeUsd, true)} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
        <Link prefetch={false} href="/app/earn" className="btn btn-ghost">Earn funding</Link>
        <Link prefetch={false} href={`/app/borrow?collateral=${r.coin === "HYPE" ? "HYPE" : r.coin === "BTC" ? "BTC" : r.coin === "ETH" ? "ETH" : "HYPE"}`} className="btn btn-dark">Borrow against</Link>
        <Link prefetch={false} href={`/s?t=market&coin=${r.coin}`} className="btn btn-ghost" style={{ gridColumn: "span 2" }}>Share {r.coin} safe LTV</Link>
      </div>
    </div>
  );
}
