"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
const AutoYield = dynamic(() => import("@/components/app/AutoYield"), { ssr: false });
const FixedYield = dynamic(() => import("@/components/app/FixedYield"), { ssr: false, loading: () => <div className="shim" style={{ height: 200, borderRadius: 22 }} /> });
const LendPanel = dynamic(() => import("@/components/app/LendPanel"), { ssr: false, loading: () => <div className="shim" style={{ height: 320, borderRadius: 22 }} /> });
const FelixSP = dynamic(() => import("@/components/app/FelixSP"), { ssr: false });
const StakeKhype = dynamic(() => import("@/components/app/StakeKhype"), { ssr: false, loading: () => <div className="shim" style={{ height: 320, borderRadius: 22 }} /> });
const StrategyCalculator = dynamic(() => import("@/components/app/StrategyCalculator"), { ssr: false, loading: () => <div className="shim" style={{ height: 420, borderRadius: 22 }} /> });
const CarryScanner = dynamic(() => import("@/components/app/CarryScanner"), { ssr: false, loading: () => <div className="shim" style={{ height: 220, borderRadius: 22 }} /> });
const MorphoLeverage = dynamic(() => import("@/components/app/MorphoLeverage"), { ssr: false });
const LeverageLoop = dynamic(() => import("@/components/app/LeverageLoop"), { ssr: false, loading: () => <div className="shim" style={{ height: 320, borderRadius: 22 }} /> });
const HedgeExecutor = dynamic(() => import("@/components/app/HedgeExecutor"), { ssr: false, loading: () => <div className="shim" style={{ height: 120, borderRadius: 16 }} /> });
import { useEffect, useState } from "react";
import LazyMount from "@/components/app/LazyMount";
const InterestToHype = dynamic(() => import("@/components/app/InterestToHype"), { ssr: false });
import { useQuery } from "@tanstack/react-query";
import { useRates } from "@/components/app/hooks";
import { LoadError, PageTitle, Skeleton, Stat } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { pct, usd, num } from "@/lib/format";

type Funding = { nowApr: number | null; avg7Apr: number | null; positiveShare: number | null; markPx: number | null; points: [number, number][] };

function useFunding() {
  return useQuery({ queryKey: ["funding", "HYPE"], queryFn: async () => (await (await fetch("/api/funding?coin=HYPE")).json()) as Funding, refetchInterval: 60_000 });
}

function Seg({ value, onChange }: { value: "pools" | "strats"; onChange: (v: "pools" | "strats") => void }) {
  return (
    <div className="glass" role="tablist" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4, padding: 4, borderRadius: 16, marginBottom: 16, maxWidth: 420 }}>
      {(["strats", "pools"] as const).map((k) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          style={{ minHeight: 44, border: 0, borderRadius: 12, cursor: "pointer", fontSize: 15, fontWeight: 600, background: value === k ? "var(--navy)" : "transparent", color: value === k ? "var(--on-navy)" : "var(--ink)", transition: "background .25s, color .25s" }}>
          {k === "pools" ? "Pools" : "Strategies"}
        </button>
      ))}
    </div>
  );
}

function DeltaNeutral() {
  const { data, isLoading, isError, refetch } = useFunding();
  const [size, setSize] = useState("5000");
  const s = Number(size.replace(/,/g, "")) || 0;
  const apr = data?.avg7Apr ?? data?.nowApr ?? 0;
  const px = data?.markPx ?? 0;
  const pts = data?.points ?? [];
  const lo = Math.min(...pts.map((p) => p[1]), 0), hi = Math.max(...pts.map((p) => p[1]), 1e-7);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${(i / Math.max(1, pts.length - 1)) * 300} ${70 - ((p[1] - lo) / (hi - lo || 1)) * 60}`).join(" ");
  return (
    <div className="card lift" style={{ display: "flex", flexDirection: "column", gap: 14, boxShadow: "inset 0 0 0 2px var(--aqua), 0 14px 34px rgba(34,179,154,0.18)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="pill pill-deep"><span className="dot-live" style={{ width: 7, height: 7 }} />Live data</span>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>Non-custodial · your wallet</span>
      </div>
      <div className="serif" style={{ fontSize: 20, lineHeight: 1.25 }}>HYPE funding, <em className="grad">delta-neutral</em></div>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>Hold spot HYPE and short the same size on Hyperliquid perps. Price moves cancel out; when funding is positive, longs pay you every hour.</p>
      {isError && !data ? <LoadError what="Funding data" onRetry={() => refetch()} /> : isLoading ? <Skeleton h={90} /> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            <Stat label="Funding now" value={data?.nowApr != null ? pct(data.nowApr) : "—"} tone="dark" />
            <Stat label="7-day average" value={data?.avg7Apr != null ? pct(data.avg7Apr) : "—"} tone="aqua" />
            <Stat label="Hours positive" value={data?.positiveShare != null ? pct(data.positiveShare, 0) : "—"} />
          </div>
          {pts.length > 1 && (
            <svg viewBox="0 0 300 76" width="100%" height="76" preserveAspectRatio="none" role="img" aria-label="Hourly HYPE funding, last 7 days" style={{ background: "var(--surface-3)", borderRadius: 12 }}>
              <path d={path} fill="none" stroke="#22B39A" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </>
      )}
      <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
        <label htmlFor="size" style={{ fontSize: 12, color: "var(--muted)" }}>Position size (USD)</label>
        <input id="size" inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value.replace(/[^0-9.,]/g, ""))} className="num" style={{ border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
      </div>
      <ol style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
        <li style={{ display: "flex", justifyContent: "space-between" }}><span>1 · Buy spot HYPE</span><b className="num">{px ? num(s / 2 / px, 2) : "—"} HYPE</b></li>
        <li style={{ display: "flex", justifyContent: "space-between" }}><span>2 · Short HYPE perp, 1×</span><b className="num">{px ? num(s / 2 / px, 2) : "—"} HYPE</b></li>
        <li style={{ display: "flex", justifyContent: "space-between" }}><span>3 · Collect funding hourly</span><b className="num" style={{ color: "var(--aqua-deep)" }}>≈ {usd((s / 2) * apr)}/yr</b></li>
      </ol>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--muted)" }}>Estimate uses the 7-day average on the hedged half of your size. Funding can turn negative; you can close both legs at any time. Orders fill at market with up to 1% slippage.</p>
      <LazyMount h={120} margin="0px"><HedgeExecutor sizeUsd={s} /></LazyMount>
      <a href="https://app.hyperliquid.xyz/trade/HYPE" target="_blank" rel="noopener noreferrer" style={{ alignSelf: "center", fontSize: 13, color: "var(--aqua-deep)", display: "inline-flex", gap: 4, alignItems: "center", minHeight: 40 }}>View on Hyperliquid <Icon name="ext" size={13} /></a>
    </div>
  );
}

/** Covered calls run on Rysk (HyperEVM). Until Rysk opens taker access to integrators, this hands off to Rysk's app. */
function CoveredCall() {
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Logo name="Rysk" size={28} /><span style={{ fontSize: 13, color: "var(--muted)" }}>Covered calls on Rysk, HyperEVM</span>
      </div>
      <div className="serif" style={{ fontSize: 20, lineHeight: 1.25 }}>Covered call on HYPE</div>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>Lock HYPE (or kHYPE) until expiry and get the premium in stablecoins straight away. If HYPE ends above your strike, it is sold at the strike and you keep the premium; otherwise it comes back to you.</p>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6, color: "var(--muted)" }}>
        <li>Expiries on Fridays at 08:00 UTC, settled automatically</li>
        <li>Fully collateralised: no margin calls, no liquidation</li>
        <li>You give up gains above the strike for the premium</li>
      </ul>
      <a href="https://app.rysk.finance" target="_blank" rel="noopener noreferrer" className="btn btn-dark" style={{ minHeight: 46, fontSize: 15 }}>Sell a covered call on Rysk <Icon name="ext" size={15} /></a>
      <span style={{ fontSize: 12, color: "var(--muted)" }}>Opens Rysk in a new tab. You sign there from the same wallet; Amphora never holds the HYPE.</span>
    </div>
  );
}

function Pools() {
  const { data, isLoading, isError, refetch } = useRates("HYPE", "USDC");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {process.env.NEXT_PUBLIC_AMPHORA_VAULT ? (
        <div className="card" style={{ position: "relative", overflow: "hidden", background: "var(--hero)", color: "#fff", display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="blob" style={{ width: 200, height: 200, right: -70, top: -80, background: "conic-gradient(from 200deg, #22B39A, #8C82FF, #22B39A)", opacity: 0.5 }} />
          <span className="pill" style={{ position: "relative", alignSelf: "flex-start", background: "rgba(255,255,255,0.12)", color: "#fff" }}>New · small at launch</span>
          <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10 }}><Logo name="Amphora" size={30} /><div className="serif" style={{ fontSize: 20, lineHeight: 1.25 }}>Amphora USDC vault</div></div>
          <p style={{ position: "relative", margin: 0, fontSize: 14, lineHeight: 1.55, color: "#A9B4CC" }}>A Morpho vault curated by Amphora&apos;s written rules: only well-graded USDC markets, caps sized to real order-book depth, and fast exits when a market&apos;s grade drops. 10% fee on interest. Pick it in the list below to deposit.</p>
          <div style={{ position: "relative", display: "flex", gap: 8, flexWrap: "wrap" }}><Link href="/vault" className="btn btn-aqua">How it&apos;s curated</Link><Link prefetch={false} href={`/vaults/${process.env.NEXT_PUBLIC_AMPHORA_VAULT}`} className="btn btn-ghost" style={{ color: "#fff" }}>X-ray</Link></div>
        </div>
      ) : null}
      <LendPanel />
      <AutoYield />
      <LazyMount h={200}><FelixSP /></LazyMount>
      <LazyMount h={200}><FixedYield /></LazyMount>
      <div className="label" style={{ marginTop: 8 }}>All supply rates over $500k</div>
      {isLoading && !isError && <Skeleton h={160} />}
      {isError && !data && <LoadError what="Supply rates" onRetry={() => refetch()} />}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: 10 }}>
        {(data?.supply ?? []).map((s) => (
          <div key={`${s.lender.name}-${s.symbol}`} className="card lift" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
            <Logo name={s.lender.name} size={36} />
            <div style={{ flexGrow: 1 }}><div style={{ fontSize: 16, fontWeight: 600 }}>{s.symbol}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{s.lender.name} · <span className="num">{usd(s.tvlUsd, true)}</span> supplied</div></div>
            <div className="num" style={{ fontSize: 18, fontWeight: 600, color: "var(--aqua-deep)" }}>{pct(s.apy / 100, 2)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Earn() {
  const [tab, setTab] = useState<"pools" | "strats">("strats");
  // Deep links: /app/earn?tab=pools&asset=USDC (used by the carry scanner).
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "pools") setTab("pools"); }, []);
  return (
    <div>
      <PageTitle title="Earn" sub="Compare strategies on live rates, then run one from your own wallet. Nothing leaves your custody." />
      <Seg value={tab} onChange={setTab} />
      {tab === "strats" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <StrategyCalculator />
        <LazyMount h={220}><CarryScanner /></LazyMount>
        <LazyMount h={420} margin="100px">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", gap: 14, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <DeltaNeutral />
            <MorphoLeverage />
            <LeverageLoop />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <StakeKhype />
            <CoveredCall />
            <InterestToHype />
          </div>
        </div>
        </LazyMount>
        </div>
      ) : <Pools />}
    </div>
  );
}
