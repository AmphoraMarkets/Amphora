"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, useBalance } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { useRates, useRisk } from "@/components/app/hooks";
import { MiniVessel, PageTitle, Skeleton } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { Mark } from "@/components/Mark";
import { BrandIcon } from "@/components/BrandIcon";
import WalletButton from "@/components/app/WalletButton";
import StartBanner from "@/components/app/StartBanner";
import InstallApp from "@/components/app/InstallApp";
import type { LenderPosition } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import dynamic from "next/dynamic";
const HealthHistory = dynamic(() => import("@/components/app/HealthHistory"), { ssr: false });
const LiquidationWatch = dynamic(() => import("@/components/app/LiquidationWatch"), { ssr: false });
const LenderHealth = dynamic(() => import("@/components/app/LenderHealth"), { ssr: false });
const FelixTroves = dynamic(() => import("@/components/app/FelixTroves"), { ssr: false });
const MorphoLoans = dynamic(() => import("@/components/app/MorphoLoans"), { ssr: false });
const HealthAlerts = dynamic(() => import("@/components/app/HealthAlerts"), { ssr: false });
const NetInterest = dynamic(() => import("@/components/app/NetInterest"), { ssr: false });
const StressTest = dynamic(() => import("@/components/app/StressTest"), { ssr: false });
const GasTopUp = dynamic(() => import("@/components/app/GasTopUp"), { ssr: false });
const CombinedRisk = dynamic(() => import("@/components/app/CombinedRisk"), { ssr: false });
const ToHyperliquid = dynamic(() => import("@/components/app/ToHyperliquid"), { ssr: false });
const KeeperLog = dynamic(() => import("@/components/app/KeeperLog"), { ssr: false });
const Tour = dynamic(() => import("@/components/app/Tour"), { ssr: false });
const EmergencyClose = dynamic(() => import("@/components/app/EmergencyClose"), { ssr: false });
const LoanHedge = dynamic(() => import("@/components/app/LoanHedge"), { ssr: false });
const ExitCost = dynamic(() => import("@/components/app/ExitCost"), { ssr: false });
const MyCascade = dynamic(() => import("@/components/app/MyCascade"), { ssr: false });
const DemoDashboard = dynamic(() => import("@/components/app/DemoDashboard"), { ssr: false, loading: () => <div className="shim" style={{ height: 420, borderRadius: 22 }} /> });
import type { MorphoPosition } from "@/lib/morpho";
import Ticker from "@/components/app/Ticker";
import { elysium, hyperEvm } from "@/lib/chains";
import type { ClearinghouseState } from "@/lib/hl";
import { pct, usd, num } from "@/lib/format";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "morning." : h < 18 ? "afternoon." : "evening.";
}

export default function Dashboard() {
  // Deep link from a health alert: /app?rescue=morpho:<marketId> | aave:<lenderId> | felix:<troveId>
  const [rescue, setRescue] = useState<string | null>(null);
  const [toHl, setToHl] = useState(false);
  const [hedge, setHedge] = useState(false);
  const [panic, setPanic] = useState(false);
  const [demo, setDemo] = useState(false);
  useEffect(() => { const q = new URLSearchParams(window.location.search); setRescue(q.get("rescue")); if (q.get("demo") === "1") setDemo(true); }, []);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { address, isConnected } = useAccount();
  const risk = useRisk();
  const rates = useRates("HYPE", "USDC");
  const balEly = useBalance({ address, chainId: elysium.id, query: { enabled: !!address } });
  const balEvm = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address } });
  const acct = useQuery({
    queryKey: ["acct", address],
    enabled: !!address,
    queryFn: async () => (await (await fetch(`/api/account?user=${address}`)).json()) as ClearinghouseState,
    refetchInterval: 15_000
  });
  const loans = useQuery({
    queryKey: ["loans", address],
    enabled: !!address,
    queryFn: async () => (await (await fetch(`/api/lenders?user=${address}`)).json()) as { positions: LenderPosition[]; felix: FelixTrove[]; morpho?: MorphoPosition[] },
    refetchInterval: 30_000
  });
  const hype = risk.data?.assets.find((a) => a.coin === "HYPE");
  const px = hype?.mid ?? 0;
  const hypeEly = balEly.data ? Number(formatUnits(balEly.data.value, balEly.data.decimals)) : 0;
  const hypeEvm = balEvm.data ? Number(formatUnits(balEvm.data.value, balEvm.data.decimals)) : 0;
  const perpValue = Number(acct.data?.marginSummary?.accountValue ?? 0);
  const lendNet = (loans.data?.positions ?? []).reduce((a, p) => a + p.collateralUsd - p.debtUsd, 0) + (loans.data?.felix ?? []).reduce((a, t) => a + t.collUsd - t.debt, 0) + (loans.data?.morpho ?? []).reduce((a, l) => a + l.collateralUsd - l.debtUsd, 0);
  const net = (hypeEly + hypeEvm) * px + perpValue + lendNet;
  const positions = acct.data?.assetPositions ?? [];
  const hypeShort = positions.find((p) => p.position.coin === "HYPE" && Number(p.position.szi) < 0);
  const best = rates.data?.quotes[0];
  const connected = mounted && isConnected;
  const exitDemo = () => { setDemo(false); window.history.replaceState(null, "", "/app"); };

  if (demo && !connected) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <PageTitle eyebrow="Dashboard · demo" title="A look inside" />
      <DemoDashboard onExit={exitDemo} />
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <PageTitle title="Dashboard" sub={mounted ? `Good ${greeting().replace(/\.$/, "")}. Borrow at the best rate, keep loans safe, and see everything in one place.` : undefined} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", gap: 16 }}>
        <div className="rise" style={{ position: "relative", overflow: "hidden", background: "var(--hero)", color: "#fff", borderRadius: 14, boxShadow: "inset 0 0 0 1px var(--line)", padding: 22, minHeight: 200 }}>
          <div className="blob" style={{ width: 200, height: 200, right: -70, top: -80, background: "conic-gradient(from 200deg, #22B39A, #8C82FF, #22B39A)", opacity: 0.5 }} />
          {connected ? (
            <div style={{ position: "relative", display: "flex", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>Tracked value</div><div className="num" style={{ fontSize: 34, fontWeight: 600 }}>{px ? <Ticker value={net} format={(n) => usd(n)} /> : "—"}</div></div>
                <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                  <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>HYPE · Elysium</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{num(hypeEly, 3)}</div></div>
                  <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>HYPE · HyperEVM</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{num(hypeEvm, 3)}</div></div>
                  <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>Hyperliquid account</div><div className="num" style={{ fontSize: 16, fontWeight: 600, color: "var(--foam)" }}>{usd(perpValue)}</div></div>
                </div>
              </div>
              <div className="float" style={{ textAlign: "center" }}><Mark size={80} id="dh" level={hypeShort ? 56 : 82} /><div style={{ fontSize: 12, color: "var(--foam)", fontWeight: 600, marginTop: 4 }}>{hypeShort ? "Hedged" : "Unhedged"}</div></div>
            </div>
          ) : (
            <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
              <div className="serif" style={{ fontSize: 20, lineHeight: 1.25 }}>Connect to see your <em style={{ color: "var(--foam)" }}>vessel.</em></div>
              <p style={{ margin: 0, fontSize: 14, color: "#A9B4CC", lineHeight: 1.5 }}>HYPE on Elysium and HyperEVM, plus your Hyperliquid positions, read straight from the chain.</p>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <WalletButton light />
                <button onClick={() => { setDemo(true); window.history.replaceState(null, "", "/app?demo=1"); }} style={{ minHeight: 44, padding: "0 16px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: "rgba(255,255,255,0.12)", color: "#fff" }}>Try the demo</button>
              </div>
            </div>
          )}
        </div>

        <div className="card rise" style={{ display: "flex", flexDirection: "column", gap: 12, animationDelay: ".08s" }}>
          <div className="label">Market pulse · live</div>
          {/* Each row fills in on its own: the depth feed is fast, the lender race can take a few seconds on a cold cache. */}
          {(
            <>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, alignItems: "center" }}><span style={{ color: "var(--ink-2)", display: "flex", alignItems: "center", gap: 8 }}>{best && <Logo name={best.lender.name} size={20} />}Best USDC borrow vs HYPE</span><span className="num" style={{ fontWeight: 600 }}>{best ? <Ticker value={best.borrowApy / 100} format={(n) => pct(n, 2)} /> : rates.isLoading ? <Skeleton h={16} w={64} /> : "—"}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span style={{ color: "var(--ink-2)" }}>HYPE funding now (APR)</span><span className="num" style={{ fontWeight: 600, color: "var(--aqua-deep)" }}>{hype ? <Ticker value={hype.fundingApr} format={(n) => pct(n)} /> : risk.isLoading ? <Skeleton h={16} w={64} /> : "—"}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span style={{ color: "var(--ink-2)" }}>HYPE safe LTV</span><span className="num" style={{ fontWeight: 600 }}>{hype ? <Ticker value={hype.safeLtv} format={(n) => pct(n, 1)} /> : risk.isLoading ? <Skeleton h={16} w={64} /> : "—"}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span style={{ color: "var(--ink-2)" }}>HYPE price</span><span className="num" style={{ fontWeight: 600 }}>{px ? <Ticker value={px} format={(n) => usd(n)} /> : risk.isLoading ? <Skeleton h={16} w={64} /> : "—"}</span></div>
            </>
          )}
          <Link prefetch={false} href="/app/markets" className="btn btn-ghost" style={{ minHeight: 46, fontSize: 15 }}>All markets <Icon name="arrow" size={16} /></Link>
        </div>
      </div>

      {/* The three things Amphora is for, in the order most people need them. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
        {[
          { href: "/app/borrow", icon: "borrow", t: "Find the cheapest loan", d: best ? `Best USDC against HYPE now: ${pct(best.borrowApy / 100, 2)} on ${best.lender.name}` : "Every HyperEVM lender, quoted for your size" },
          { href: "/app/automations", icon: "protect", t: "Protect a loan", d: "A keeper sells just enough collateral before liquidation" },
          { href: process.env.NEXT_PUBLIC_AMPHORA_VAULT ? "/app/earn?tab=pools&asset=USDC" : "/vault", icon: "earn", t: "Lend to the Amphora vault", d: "USDC on Morpho, capped by real order-book depth" }
        ].map((c) => (
          <Link key={c.href} prefetch={false} href={c.href} className="card lift" style={{ display: "flex", gap: 12, alignItems: "center", padding: 14, textDecoration: "none", color: "var(--ink)" }}>
            <BrandIcon name={c.icon} size={28} />
            <span style={{ flex: 1 }}><span style={{ display: "block", fontWeight: 600, fontSize: 15 }}>{c.t}</span><span style={{ fontSize: 13, color: "var(--muted)" }}>{c.d}</span></span>
            <Icon name="arrow" size={16} />
          </Link>
        ))}
      </div>
      <StartBanner />
      {mounted && <Tour />}
      {mounted && <KeeperLog />}
      <InstallApp />
      {connected && <CombinedRisk perps={acct.data} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} positions={loans.data?.positions} felix={loans.data?.felix} morpho={loans.data?.morpho} />}
      {connected && <LiquidationWatch state={acct.data} risk={risk.data?.assets} />}

      {connected && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div id="loans" data-tour="loans" style={{ scrollMarginTop: 90, display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><div className="label">Loans across lenders</div><span style={{ fontSize: 13, color: "var(--muted)" }}>{(loans.data?.positions.length ?? 0) + (loans.data?.felix?.length ?? 0) + (loans.data?.morpho?.length ?? 0)} active</span></div>
          {!!loans.data?.felix?.length && <FelixTroves troves={loans.data.felix} rescueId={rescue?.startsWith("felix:") ? rescue.slice(6) : null} onChange={() => { loans.refetch(); balEvm.refetch(); }} />}
          {!!loans.data?.morpho?.length && <MorphoLoans loans={loans.data.morpho} rescueId={rescue?.startsWith("morpho:") ? rescue.slice(7) : null} onChange={() => { loans.refetch(); balEvm.refetch(); }} />}
          <LenderHealth positions={loans.data?.positions} rescueId={rescue?.startsWith("aave:") ? rescue.slice(5) : null} hideEmpty={!!loans.data?.felix?.length || !!loans.data?.morpho?.length} loading={loans.isLoading} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} onChange={() => { loans.refetch(); balEvm.refetch(); }} />
          {address && ((loans.data?.positions.length ?? 0) + (loans.data?.felix?.length ?? 0) + (loans.data?.morpho?.length ?? 0)) > 0 && (
            <button onClick={() => setHedge(true)} className="card lift" style={{ display: "flex", alignItems: "center", gap: 12, padding: 14, border: 0, cursor: "pointer", textAlign: "left", color: "var(--ink)" }}>
              <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, background: "var(--hero)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--foam)" }}><Icon name="lock" size={20} /></span>
              <span style={{ flex: 1 }}><span style={{ display: "block", fontWeight: 600, fontSize: 14 }}>{hypeShort ? "Re-size your HYPE hedge" : "Hedge your loans' HYPE"}</span><span style={{ fontSize: 12, color: "var(--muted)" }}>Short HYPE on Hyperliquid sized to your HYPE collateral, in one click</span></span>
            </button>
          )}
          {hedge && loans.data && <LoanHedge loans={loans.data} onClose={() => setHedge(false)} />}
          {address && ((loans.data?.positions.length ?? 0) + (loans.data?.felix?.length ?? 0) + (loans.data?.morpho?.length ?? 0)) > 0 && <button onClick={() => setPanic(true)} style={{ alignSelf: "flex-start", border: 0, background: "transparent", color: "var(--err-fg)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0 }}>Emergency: close all my loans</button>}
          {panic && loans.data && <EmergencyClose loans={loans.data} onClose={() => setPanic(false)} onDone={() => loans.refetch()} />}
          {address && (
            <button onClick={() => setToHl(true)} className="card lift" style={{ display: "flex", alignItems: "center", gap: 12, padding: 14, border: 0, cursor: "pointer", textAlign: "left", color: "var(--ink)" }}>
              <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, background: "var(--hero)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--foam)" }}><Icon name="bridge" size={20} /></span>
              <span style={{ flexGrow: 1 }}><b>Trade on Hyperliquid</b><span style={{ display: "block", fontSize: 13, color: "var(--muted)" }}>Send USDC from HyperEVM to your perps account in one step</span></span>
              <Icon name="arrow" size={16} />
            </button>
          )}
          {toHl && <ToHyperliquid onClose={() => setToHl(false)} />}
          {address && <GasTopUp />}
          {address && <NetInterest wallet={address} />}
          {address && loans.data && <ExitCost positions={loans.data.positions} felix={loans.data.felix} morpho={loans.data.morpho} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} />}
          {address && loans.data && <MyCascade positions={loans.data.positions} felix={loans.data.felix} morpho={loans.data.morpho} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} />}
          {address && loans.data && ((loans.data.positions ?? []).some((p) => p.debtUsd > 1) || !!loans.data.felix?.length || !!loans.data.morpho?.some((m) => m.debt > 0)) && (
            <HealthHistory wallet={address} names={Object.fromEntries([
              ...loans.data.positions.map((p) => [`aave:${p.id}`, p.name]),
              ...(loans.data.felix ?? []).map((t) => [`felix:${t.id}`, `Felix ${t.branch}`]),
              ...(loans.data.morpho ?? []).map((m) => [`morpho:${m.market.id}`, `Morpho ${m.market.collateral.symbol}/${m.market.loan.symbol}`])
            ])} />
          )}
          {address && loans.data && <StressTest positions={loans.data.positions} felix={loans.data.felix} morpho={loans.data.morpho} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} />}
          {address && <HealthAlerts wallet={address} hasDebt={(loans.data?.positions ?? []).some((p) => p.debtUsd > 1) || !!loans.data?.felix?.length || !!loans.data?.morpho?.some((m) => m.debt > 0)} />}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><div className="label">Hyperliquid positions</div>{connected && <span style={{ fontSize: 13, color: "var(--muted)" }}>{positions.length} open</span>}</div>
        {!connected && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>Connect a wallet to see open positions.</div>}
        {connected && acct.isLoading && <Skeleton h={70} />}
        {connected && !acct.isLoading && positions.length === 0 && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>No open perp positions. <Link prefetch={false} href="/app/earn" style={{ color: "var(--aqua-deep)", fontWeight: 600 }}>Start a delta-neutral strategy</Link>.</div>}
        {positions.map((p) => {
          const sz = Number(p.position.szi);
          const coinRisk = risk.data?.assets.find((a) => a.coin === p.position.coin);
          return (
            <div key={p.position.coin} className="card lift" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <MiniVessel id={`pv-${p.position.coin}`} level={(coinRisk?.safeLtv ?? 0.3) / 0.7} size={36} />
              <div style={{ flexGrow: 1 }}><div style={{ fontSize: 16, fontWeight: 600 }}>{p.position.coin} {sz < 0 ? "short" : "long"}</div><div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{num(Math.abs(sz), 4)} @ {usd(Number(p.position.entryPx))}</div></div>
              <div style={{ textAlign: "right" }}><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{usd(Number(p.position.positionValue))}</div><div className="num" style={{ fontSize: 12, color: Number(p.position.unrealizedPnl) >= 0 ? "var(--aqua-deep)" : "var(--err-fg)" }}>{Number(p.position.unrealizedPnl) >= 0 ? "+" : ""}{usd(Number(p.position.unrealizedPnl))}</div></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
