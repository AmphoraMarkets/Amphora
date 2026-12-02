"use client";
import dynamic from "next/dynamic";
const FelixOpen = dynamic(() => import("@/components/app/FelixOpen"), { ssr: false });
const DirectBorrow = dynamic(() => import("@/components/app/DirectBorrow"), { ssr: false });
const MorphoBorrow = dynamic(() => import("@/components/app/MorphoBorrow"), { ssr: false });
const SplitBorrow = dynamic(() => import("@/components/app/SplitBorrow"), { ssr: false });
const LoanBacktest = dynamic(() => import("@/components/app/LoanBacktest"), { ssr: false });
const RateOrder = dynamic(() => import("@/components/app/RateOrder"), { ssr: false });
import { RATE_ORDER } from "@/lib/morpho";
import type { SplitPlan } from "@/lib/splitBorrow";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRates, useRisk } from "@/components/app/hooks";
import { PageTitle, Skeleton, Stat } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { pct, usd, num } from "@/lib/format";
import Ticker from "@/components/app/Ticker";
import { Sheet } from "@/components/app/Sheet";
import { chanceWords, liqChance, type Vol } from "@/lib/liqOdds";
import RateHistory from "@/components/app/RateHistory";
import RateAlerts from "@/components/app/RateAlerts";
import { GRADE_PENALTY, GradeBadge, useGrades } from "@/components/app/GradeBadge";

const COLL = ["HYPE", "kHYPE", "BTC", "ETH", "SOL"] as const;
const BOR = ["USDC", "USDT0", "feUSD"] as const;
const CHIP_LOGO: Record<string, string> = { HYPE: "HYPE", kHYPE: "Kinetiq", BTC: "BTC", ETH: "ETH", SOL: "SOL", USDC: "USDC", USDT0: "USDT", feUSD: "Felix" };
const RISK_COIN: Record<string, { coin: string; haircut: number }> = { HYPE: { coin: "HYPE", haircut: 1 }, kHYPE: { coin: "HYPE", haircut: 0.9 }, BTC: { coin: "BTC", haircut: 1 }, ETH: { coin: "ETH", haircut: 1 }, SOL: { coin: "SOL", haircut: 1 } };
const BODY = "M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z";

function Select<T extends string>({ id, label, value, options, onChange }: { id: string; label: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor={id} className="label">{label}</label>
      <div role="radiogroup" aria-labelledby={id} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {options.map((o) => (
          <button key={o} role="radio" aria-checked={value === o} onClick={() => onChange(o)}
            style={{ minHeight: 44, padding: "0 14px", border: 0, borderRadius: 999, cursor: "pointer", fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, background: value === o ? "var(--navy)" : "var(--surface)", color: value === o ? "var(--on-navy)" : "var(--ink)", boxShadow: value === o ? "none" : "inset 0 0 0 1px var(--line-2)" }}>
            {CHIP_LOGO[o] && <Logo name={CHIP_LOGO[o]} size={20} />}{o}
          </button>
        ))}
      </div>
      <span id={id} hidden>{label}</span>
    </div>
  );
}

function BorrowInner() {
  // Query params are read after mount (not useSearchParams), so the page renders on the server without a Suspense bailout.
  const [collateral, setCollateral] = useState<(typeof COLL)[number]>("HYPE");
  const [borrow, setBorrow] = useState<(typeof BOR)[number]>("USDC");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("collateral") as (typeof COLL)[number] | null, b = q.get("borrow") as (typeof BOR)[number] | null;
    if (c && COLL.includes(c)) setCollateral(c);
    if (b && BOR.includes(b)) setBorrow(b);
    const a = q.get("amount"), l = Number(q.get("ltv"));
    if (a && /^\d+(\.\d+)?$/.test(a)) setAmount(a);
    if (l >= 5 && l <= 80) setLtv(Math.round(l));
  }, []);
  const [amount, setAmount] = useState("100");
  const [ltv, setLtv] = useState(35);
  const risk = useRisk();
  const rates = useRates(collateral, borrow);
  const [racing, setRacing] = useState(true);
  const [route, setRoute] = useState<{ id: string; qty: number; amount: number; apy: number; mid?: string } | null>(null);
  // Loans with a high chance of liquidation get one extra, explicit confirmation and a safer LTV to switch to.
  const [risky, setRisky] = useState<{ id: string; qty: number; amount: number; apy: number; mid?: string } | null>(null);
  useEffect(() => { setRacing(true); const t = setTimeout(() => setRacing(false), 1100); return () => clearTimeout(t); }, [collateral, borrow, rates.dataUpdatedAt]);

  const rc = RISK_COIN[collateral];
  const row = risk.data?.assets.find((a) => a.coin === rc.coin);
  const price = row?.mid ?? 0;
  const safe = (row?.safeLtv ?? 0) * rc.haircut;
  const liq = row?.liqThreshold ? row.liqThreshold * rc.haircut : 0;
  const qty = Number(amount.replace(/,/g, "")) || 0;
  const collUsd = qty * price;
  const borrowUsd = (collUsd * ltv) / 100;
  const liqPrice = liq && qty ? borrowUsd / (qty * liq) : 0;
  const vols = useQuery({ queryKey: ["vol"], queryFn: async () => (await (await fetch("/api/vol")).json()) as { vols: Vol[] }, staleTime: 3600e3 });
  const sigma = vols.data?.vols.find((v) => v.coin === rc.coin)?.dailyVol ?? 0;
  const odds = (d: number) => (sigma && liqPrice && price ? liqChance(price, liqPrice, sigma, d) : null);
  // Rate impact: how this borrow's size moves each lender's variable rate (debounced, size rounded to 2 digits).
  const [sizeKey, setSizeKey] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => { const n = borrowUsd >= 1000 ? Number(borrowUsd.toPrecision(2)) : 0; setSizeKey(n); }, 450);
    return () => clearTimeout(t);
  }, [borrowUsd]);
  // Split borrow: for a large size, the cheapest way may be to spread it over several lenders.
  const split = useQuery({
    queryKey: ["split", collateral, borrow, sizeKey, ltv],
    enabled: sizeKey >= 20_000 && borrow !== "feUSD",
    staleTime: 60_000,
    queryFn: async () => (await (await fetch(`/api/rates/split?collateral=${collateral}&borrow=${borrow}&amount=${sizeKey}&ltv=${ltv / 100}`)).json()) as SplitPlan
  });
  const [splitOpen, setSplitOpen] = useState(false);
  const [bt, setBt] = useState(false);
  const [ro, setRo] = useState(false);
  const impact = useQuery({
    queryKey: ["impact", collateral, borrow, sizeKey],
    enabled: sizeKey > 0 && borrow !== "feUSD",
    staleTime: 60_000,
    queryFn: async () => ((await (await fetch(`/api/rates/impact?collateral=${collateral}&borrow=${borrow}&amount=${sizeKey}`)).json()) as { impact?: Record<string, { now: number; after: number }> }).impact ?? {}
  });
  const after = (q: { lender: { id: string }; borrowApy: number }) => {
    const r = impact.data?.[q.lender.id];
    return r ? Math.max(0, q.borrowApy + (r.after - r.now)) : q.borrowApy;
  };
  const grades = useGrades();
  const [bySafety, setBySafety] = useState(false);
  const gradeOf = (q: { lender: { id: string }; market?: { id: string } }) => grades.data?.[q.lender.id === "morpho" && q.market ? `morpho:${q.market.id.toLowerCase()}` : q.lender.id];
  const quotes = useMemo(() => {
    const list = rates.data?.quotes ?? [];
    const hasImpact = !!impact.data && Object.keys(impact.data).length > 0;
    if (!hasImpact && !bySafety) return list;
    // Rank by the rate you would actually pay after your own borrow moves it, optionally plus a penalty for lower grades.
    const cost = (q: (typeof list)[number]) => (hasImpact ? after(q) : q.borrowApy) + (bySafety ? GRADE_PENALTY[gradeOf(q)?.grade ?? "C"] : 0);
    return [...list].sort((x, y) => Number(y.open !== false) - Number(x.open !== false) || cost(x) - cost(y));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rates.data, impact.data, bySafety, grades.data]);
  const morphoMarket = (route?.mid ? quotes.find((q) => q.market?.id === route.mid) : undefined)?.market ?? quotes.find((q) => q.lender.id === "morpho")?.market;
  // Until depth data arrives (or if it fails) show that, never "not borrowable" or a red vessel.
  const depth: "ok" | "loading" | "error" = row ? "ok" : risk.isError ? "error" : "loading";
  const status = depth !== "ok" ? { t: depth === "loading" ? "Checking depth…" : "Depth unavailable", c: "var(--muted)", fill: "var(--line-2)" } : ltv / 100 <= safe * 0.85 ? { t: "Safe", c: "var(--ok-fg)", fill: "#22B39A" } : ltv / 100 <= safe ? { t: "Careful", c: "var(--warn-fg)", fill: "#F2B544" } : { t: "Above safe limit", c: "var(--err-fg)", fill: "#E0704F" };
  const level = 70 + (ltv / 90) * 46;
  const maxSlider = 85;
  const safePct = Math.min(100, (safe * 100 / maxSlider) * 100);
  const liqPct = Math.min(100, (liq * 100 / maxSlider) * 100);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 16, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <PageTitle title="Borrow" sub="Every lender in the Hyperliquid stack raced live. Your limit comes from real order-book depth." />
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Select id="coll" label="Collateral" value={collateral} options={COLL} onChange={setCollateral} />
          <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
            <label htmlFor="amt" style={{ position: "absolute", left: -9999 }}>Collateral amount</label>
            <input id="amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 28, fontWeight: 600, color: "var(--ink)", minHeight: 44, outline: "none" }} />
            <span style={{ fontWeight: 600 }}>{collateral}</span>
          </div>
          <div className="num" style={{ fontSize: 13, color: "var(--muted)", marginTop: -8 }}>{depth === "ok" ? <>≈ {usd(collUsd)} at {usd(price)}</> : depth === "loading" ? "Reading the live price…" : <>Live price unavailable · <button onClick={() => risk.refetch()} style={{ border: 0, background: "none", padding: 0, color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", font: "inherit" }}>Try again</button></>}</div>
          <Select id="bor" label="Borrow" value={borrow} options={BOR} onChange={setBorrow} />
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><div className="label">Position health</div><div style={{ fontSize: 13, fontWeight: 700, color: status.c }}>{status.t}</div></div>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <svg viewBox="0 0 120 146" width="96" height="117" role="img" aria-label={`Position health ${status.t}`}>
              <defs><clipPath id="hc"><path d={BODY} /></clipPath></defs>
              <path d="M51 22 C37 21 32 34 38 47 M69 22 C83 21 88 34 82 47" fill="none" stroke="#14213D" strokeWidth="5" strokeLinecap="round" />
              <path d={BODY} fill="var(--surface-2)" />
              <g clipPath="url(#hc)"><rect x="20" y={level} width="80" height="80" fill={status.fill} style={{ transition: "y .4s, fill .4s" }} /></g>
              <path d="M52 16 L68 16 L67 39 L53 39 Z" fill="#fff" stroke="#14213D" strokeWidth="3" />
              <path d={BODY} fill="none" stroke="#14213D" strokeWidth="3.2" />
              <rect x="41" y="8" width="38" height="9" rx="4.5" fill="#14213D" />
              <path d="M54 120 L66 120 L64 130 L56 130 Z" fill="#14213D" />
            </svg>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div className="num" style={{ fontSize: 34, fontWeight: 600 }}>{ltv}%<span style={{ fontSize: 14, fontWeight: 500, color: "var(--muted)", fontFamily: "var(--sans)" }}> LTV</span></div>
              <div style={{ fontSize: 13, lineHeight: 1.45, color: "var(--ink-2)" }}>{depth === "ok" ? <>Safe limit from depth: <b className="num">{safe ? pct(safe, 0) : "not borrowable"}</b>. Liquidation near <b className="num">{liq ? pct(liq, 0) : "—"}</b>.</> : depth === "loading" ? "Reading the order book to set your safe limit…" : "The order-book feed is not answering, so there is no safe limit to show. Lender offers below still work."}</div>
            </div>
          </div>
          <label htmlFor="ltv" style={{ fontSize: 13, color: "var(--muted)" }}>Drag to set how much you borrow</label>
          <div aria-hidden style={{ height: 8, borderRadius: 4, marginBottom: -14, background: depth !== "ok" ? "var(--line-2)" : `linear-gradient(90deg, #22B39A 0%, #22B39A ${safePct * 0.85}%, #F2B544 ${safePct * 0.85}%, #F2B544 ${safePct}%, #E0704F ${safePct}%)` }} />
          <input id="ltv" type="range" min={0} max={maxSlider} value={ltv} onChange={(e) => setLtv(Number(e.target.value))} style={{ width: "100%", minHeight: 44 }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
            <Stat label={`You borrow (${borrow})`} value={num(borrowUsd, 0)} />
            <Stat label={`Liquidation price (${collateral})`} value={liqPrice ? usd(liqPrice) : "—"} />
          </div>
          {depth === "ok" && odds(30) != null && (() => {
            const m = odds(30)!, w = odds(7)!;
            return <div style={{ fontSize: 13, lineHeight: 1.5, color: m >= 0.1 ? "var(--err-fg)" : m >= 0.02 ? "var(--warn-fg)" : "var(--ink-2)" }}>Chance {collateral} touches the liquidation price: <b className="num">{chanceWords(w)}</b> in 7 days, <b className="num">{chanceWords(m)}</b> in 30, at its last 60 days of volatility. Sharp crashes make the real odds higher.</div>;
          })()}
          {liqPct > 0 && ltv > safe * 100 && <div style={{ background: "var(--err-bg)", color: "var(--err-fg)", borderRadius: 14, padding: "10px 12px", fontSize: 13, lineHeight: 1.5 }}>This is above Amphora&apos;s safe limit for {collateral}. A lender may allow it, but a liquidation could move the market more than {2}%.</div>}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="label">Route race · {borrow} vs {collateral}</div>
          <button onClick={() => rates.refetch()} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontSize: 14, fontWeight: 600, minHeight: 44, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}><Icon name="refresh" size={16} />Refresh</button>
        </div>
        <div role="group" aria-label="Sort offers" style={{ display: "flex", gap: 6, fontSize: 13 }}>
          {([[false, "Cheapest"], [true, "Cheapest with safety"]] as const).map(([v, l]) => <button key={l} onClick={() => setBySafety(v)} aria-pressed={bySafety === v} style={{ minHeight: 34, padding: "0 12px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, background: bySafety === v ? "var(--navy)" : "var(--surface)", color: bySafety === v ? "var(--on-navy)" : "var(--ink)", boxShadow: bySafety === v ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{l}</button>)}
          {bySafety && <span style={{ alignSelf: "center", color: "var(--muted)", fontSize: 12 }}>B +0.5, C +1.5, D +3 points</span>}
        </div>
        {(racing || rates.isLoading) && !rates.isError && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} h={86} />)}
        {rates.isError && !rates.data && (
          <div className="card" role="alert" style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 14, color: "var(--ink-2)" }}>
            <b style={{ color: "var(--ink)" }}>Lender rates did not load.</b>
            <span>One of the lenders or our rate service is slow right now. Nothing was sent from your wallet. <a href="/status">Status</a></span>
            <button onClick={() => rates.refetch()} className="btn btn-dark" style={{ minHeight: 44, alignSelf: "flex-start" }}>Try again</button>
          </div>
        )}
        {!racing && !rates.isLoading && !rates.isError && quotes.length === 0 && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>No live lender offers {borrow} against {collateral} right now. Try another pair.</div>}
        {qty > 0 && depth === "ok" && <a href={`/s?${new URLSearchParams({ t: "plan", collateral, borrow, amount: String(qty), ltv: String(ltv) })}`} target="_blank" rel="noopener" className="btn btn-ghost" style={{ minHeight: 42, fontSize: 14, alignSelf: "flex-start" }}><Icon name="ext" size={14} />Share this plan</a>}
        {qty > 0 && depth === "ok" && <button onClick={() => setBt(true)} className="btn btn-ghost" style={{ minHeight: 42, fontSize: 14, alignSelf: "flex-start" }}>Backtest this loan: what would the last 90 days have done to it?</button>}
        {RATE_ORDER && qty > 0 && borrowUsd >= 100 && <button onClick={() => setRo(true)} className="btn btn-ghost" style={{ minHeight: 42, fontSize: 14, alignSelf: "flex-start" }}>Rate too high? Borrow automatically when it drops</button>}
        {ro && <RateOrder collateral={collateral} borrow={borrow} collateralAmount={qty} borrowAmount={borrowUsd} venues={quotes.filter((q) => q.open !== false && ltv / 100 <= q.maxLtv - 0.05 && ((q.lender.id === "hyperlend" || q.lender.id === "hypurrfi") || (q.lender.id === "morpho" && q.market))).map((q) => ({ id: q.lender.id, label: q.lender.name, apy: q.borrowApy, kind: q.lender.id === "morpho" ? "morpho" as const : "aave" as const, market: q.market, maxLtv: q.maxLtv }))} onClose={() => setRo(false)} />}
        {bt && <LoanBacktest collateral={collateral} borrow={borrow} amount={qty} ltv={ltv / 100} onClose={() => setBt(false)} />}
        {!racing && split.data && split.data.legs?.length > 1 && split.data.savingBps >= 5 && (
          <div className="card rise" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8, boxShadow: "inset 0 0 0 1.5px var(--aqua)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <div><div style={{ fontWeight: 600, fontSize: 16 }}>Split across {split.data.legs.length} lenders</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{split.data.legs.map((l) => `${l.name} ${Math.round(l.share * 100)}%`).join(" · ")}</div></div>
              <div style={{ textAlign: "right" }}><div className="num" style={{ fontSize: 18, fontWeight: 600 }}>{pct(split.data.blendedApy / 100, 2)}</div><div className="num" style={{ fontSize: 12, color: "var(--ok-fg)", fontWeight: 600 }}>{(split.data.savingBps / 100).toFixed(2)} pts cheaper</div></div>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>A borrow this size pushes one lender&apos;s rate up. Spread out, it saves about <b className="num" style={{ color: "var(--ink)" }}>{usd((borrowUsd * split.data.savingBps) / 10_000)}</b> a year vs {split.data.bestSingle?.name} alone.</div>
            <button onClick={() => setSplitOpen(true)} disabled={qty <= 0} className="btn btn-dark" style={{ minHeight: 46 }}>Borrow split</button>
          </div>
        )}
        {splitOpen && split.data && <SplitBorrow plan={split.data} collateralAmount={qty} borrowAmount={borrowUsd * Math.min(1, split.data.amount / Math.max(1, sizeKey))} onClose={() => setSplitOpen(false)} />}
        {!racing && quotes.map((q, i) => {
          const fits = ltv / 100 <= q.maxLtv;
          const open = q.open !== false;
          const best = i === 0 && open;
          const liquid = !(q.liquidityUsd > 0) || borrowUsd <= q.liquidityUsd;
          const canDirect = !!q.direct && fits && liquid && qty > 0 && borrowUsd >= 1;
          return (
            <div key={q.market?.id ?? q.lender.id} className="card rise" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, animationDelay: `${i * 0.08}s`, opacity: open ? 1 : 0.62, ...(best ? { animation: "rise .6s both, glow 2.4s ease-in-out infinite" } : {}) }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Logo name={"amphora" in q && q.amphora ? "Amphora" : q.lender.name} size={38} />
                <div style={{ flexGrow: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 16, fontWeight: 600 }}>{q.lender.name}<GradeBadge g={gradeOf(q)} />{best && <span className="pill pill-deep">Best</span>}{!open && <span className="pill pill-none">{"amphora" in q && q.amphora ? "Opening soon" : "Closed"}</span>}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{open ? `HyperEVM · ${q.note ?? (q.lender.kind === "cdp" ? "mints feUSD" : "variable rate")}` : "amphora" in q && q.amphora ? `Amphora's own Morpho market: ${q.status}` : `Not accepting new loans: ${q.status}`}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="num" style={{ fontSize: 18, fontWeight: 600 }}><Ticker value={q.borrowApy / 100} format={(n) => pct(n, 2)} /></div>
                  {open && after(q) - q.borrowApy >= 0.05 && <div className="num" title="Your borrow raises this lender's utilization, which raises its variable rate." style={{ fontSize: 12, fontWeight: 600, color: after(q) - q.borrowApy >= 1 ? "var(--err-fg)" : "var(--warn-fg)" }}>→ {pct(after(q) / 100, 2)} after yours</div>}
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{q.lender.kind === "isolated" ? "liq. LTV" : "max LTV"} {pct(q.maxLtv, 0)}</div>
                </div>
              </div>
              {open && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
                  <span>Yearly cost on your size: <b className="num" style={{ color: "var(--ink)" }}>{usd((borrowUsd * after(q)) / 100)}</b></span>
                  {q.liquidityUsd > 0 && <span>Available <span className="num">{usd(q.liquidityUsd, true)}</span></span>}
                </div>
              )}
              {open && (q.direct ? (
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => { const r = { id: q.lender.id, qty, amount: borrowUsd, apy: q.borrowApy, mid: q.market?.id }; if ((odds(30) ?? 0) > 0.1) setRisky(r); else setRoute(r); }} disabled={!canDirect} className={best ? "btn btn-dark" : "btn btn-ghost"} style={{ flexGrow: 1, minHeight: 46, fontSize: 15, opacity: canDirect ? 1 : 0.55 }}>
                    {!fits ? `Above ${q.lender.name} max LTV` : !liquid ? "Not enough liquidity" : borrowUsd < 1 ? "Set an amount" : "Borrow here"}
                  </button>
                  <a href={q.lender.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${q.lender.name}`} className="btn btn-ghost" style={{ minHeight: 46, width: 46, padding: 0 }}><Icon name="ext" size={16} /></a>
                </div>
              ) : (
                <a href={q.lender.url} target="_blank" rel="noopener noreferrer" className={best ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 46, fontSize: 15 }} aria-disabled={!fits}>
                  {fits ? `Borrow on ${q.lender.name}` : `Above ${q.lender.name} max LTV`} <Icon name="ext" size={16} />
                </a>
              ))}
            </div>
          );
        })}
        <div className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: 14 }}>
          <span style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--hero)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }} aria-hidden>Hk</span>
          <div style={{ flexGrow: 1 }}><div style={{ fontSize: 15, fontWeight: 600 }}>Hock · fixed term on Elysium</div><div style={{ fontSize: 12, color: "var(--muted)" }}>Borrow HYPE against Elysium tokens. 1–14 days, no liquidations.</div></div>
          <a href="https://hock.markets" target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ minHeight: 44, padding: "0 14px", fontSize: 14 }}>Quote <Icon name="ext" size={14} /></a>
        </div>
        <RateHistory borrow={borrow} live={quotes.filter((q) => q.open !== false).map((q) => ({ id: q.lender.id, name: q.lender.name, apy: q.borrowApy }))} />
        <RateAlerts borrow={borrow} collateral={collateral} lenders={quotes.filter((q) => q.open !== false).map((q) => ({ id: q.lender.id, name: q.lender.name, apy: q.borrowApy }))} />
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--muted)" }}>Rates: live lender data via DefiLlama, refreshed every few minutes. &ldquo;Borrow here&rdquo; signs supply and borrow from your wallet straight to the lender&apos;s contracts on HyperEVM. Amphora never holds your collateral.</p>
      </div>
      {risky && (() => {
        const m = odds(30) ?? 0;
        // Highest whole-number LTV whose 30-day odds stay under 5% (liquidation price scales with LTV).
        const safer = sigma && liq ? Array.from({ length: ltv }, (_, i) => ltv - i).find((l) => liqChance(price, (price * l) / (100 * liq), sigma, 30) < 0.05) : undefined;
        return (
          <Sheet title="High chance of liquidation" onClose={() => setRisky(null)}>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 15, lineHeight: 1.55 }}>
              <p style={{ margin: 0 }}>At {Math.round(ltv)}% LTV this loan has <b className="num">{chanceWords(m)}</b> chance of being liquidated within 30 days, based on {collateral}&apos;s moves over the last 60 days. A liquidation sells part of your collateral at a penalty.</p>
              {safer && <p style={{ margin: 0, color: "var(--ink-2)" }}>At <b>{safer}% LTV</b> the chance drops under 5%, and you would borrow about <b className="num">{num((collUsd * safer) / 100, 0)} {borrow}</b>.</p>}
              {safer && <button onClick={() => { setLtv(safer); setRisky(null); }} className="btn btn-dark" style={{ minHeight: 48 }}>Use {safer}% LTV instead</button>}
              <button onClick={() => { setRoute(risky); setRisky(null); }} className="btn btn-ghost" style={{ minHeight: 48, color: "var(--err-fg)" }}>I understand, borrow at {Math.round(ltv)}%</button>
              <button onClick={() => setRisky(null)} className="btn btn-ghost" style={{ minHeight: 44 }}>Cancel</button>
            </div>
          </Sheet>
        );
      })()}
      {route && route.id === "felix" && collateral !== "SOL" && <FelixOpen branch={collateral === "ETH" ? "HYPE" : collateral} collateralAmount={route.qty} borrowAmount={route.amount} suggestedRate={route.apy} onClose={() => setRoute(null)} />}
      {route && route.id === "morpho" && morphoMarket && <MorphoBorrow market={morphoMarket} collateral={collateral} collateralAmount={route.qty} borrowAmount={route.amount} onClose={() => setRoute(null)} />}
      {route && route.id !== "felix" && route.id !== "morpho" && <DirectBorrow lenderId={route.id} collateral={collateral} borrow={borrow} collateralAmount={route.qty} borrowAmount={route.amount} onClose={() => setRoute(null)} />}
    </div>
  );
}

export default function Borrow() {
  return <BorrowInner />;
}
