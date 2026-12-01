"use client";
import { useState } from "react";
import { priceOf, type LenderPosition } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import type { MorphoPosition } from "@/lib/morpho";
import { usd } from "@/lib/format";
import { useQuery } from "@tanstack/react-query";
import { chanceWords, liqChance, type Vol } from "@/lib/liqOdds";

type Fam = "hype" | "btceth" | "stable";
const famOf = (sym: string): Fam => (/USD|feUSD/i.test(sym) ? "stable" : /HYPE/i.test(sym) ? "hype" : "btceth");
const SAFE = 1.2;

/**
 * What-if: drop HYPE (and its staked forms) and BTC/ETH by a chosen percent and see every loan's health afterwards.
 * Assumes debts are stablecoins and liquidation thresholds stay as they are; it is an estimate, not a forecast.
 */
export default function StressTest({ positions = [], felix = [], morpho = [], mids = {} }: { positions?: LenderPosition[]; felix?: FelixTrove[]; morpho?: MorphoPosition[]; mids?: Record<string, number> }) {
  const [hype, setHype] = useState(30);
  const [btc, setBtc] = useState(20);
  const vols = useQuery({ queryKey: ["vol"], queryFn: async () => (await (await fetch("/api/vol")).json()) as { vols: Vol[] }, staleTime: 3600e3 });
  const volOf = (c: string) => vols.data?.vols.find((v) => v.coin === c)?.dailyVol ?? 0;
  const drop = (f: Fam) => (f === "hype" ? hype : f === "btceth" ? btc : 0) / 100;

  const loans = [
    ...positions.filter((p) => p.debtUsd > 1 && p.healthFactor != null).map((p) => {
      // Weight each collateral by its USD value, then shrink each by its family's drop.
      const parts = p.supplied.filter((x) => x.collateral).map((x) => ({ fam: famOf(x.symbol), usd: x.amount * priceOf(x.symbol, mids) }));
      const tot = parts.reduce((a, x) => a + x.usd, 0) || 1;
      const factor = parts.reduce((a, x) => a + (x.usd / tot) * (1 - drop(x.fam)), 0) || 1;
      const exposure = parts.filter((x) => x.fam !== "stable").reduce((a, x) => a + x.usd, 0) / tot;
      const fam: Fam = parts.filter((x) => x.fam !== "stable").sort((a, b) => b.usd - a.usd)[0]?.fam ?? "stable";
      return { key: `a${p.id}`, label: p.name, hf: p.healthFactor as number, factor, debtUsd: p.debtUsd, exposure, fam };
    }),
    ...felix.filter((t) => t.debt > 0).map((t) => ({ key: `f${t.id}`, label: `Felix ${t.branch}`, hf: t.healthFactor, factor: 1 - drop(famOf(t.branch)), debtUsd: t.debt, exposure: 1, fam: famOf(t.branch) })),
    ...morpho.filter((l) => l.debt > 0 && l.healthFactor != null).map((l) => ({ key: `m${l.market.id}`, label: `Morpho ${l.market.collateral.symbol}/${l.market.loan.symbol}`, hf: l.healthFactor as number, factor: 1 - drop(famOf(l.market.collateral.symbol)), debtUsd: l.debtUsd, exposure: 1, fam: famOf(l.market.collateral.symbol) }))
  ];
  if (!loans.length) return null;
  const hit = loans.filter((l) => l.hf * l.factor < 1).length;

  const slider = (label: string, v: number, set: (n: number) => void) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{label}</span><b className="num" style={{ color: v ? "var(--err-fg)" : "var(--ink)" }}>−{v}%</b></span>
      <input type="range" min={0} max={80} step={5} value={v} onChange={(e) => set(Number(e.target.value))} aria-label={`${label} price drop`} style={{ width: "100%", minHeight: 32, accentColor: "var(--navy)" }} />
    </label>
  );

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">What if prices drop?</div>
        <span className="pill" style={{ background: hit ? "var(--err-bg)" : "var(--ok-bg)", color: hit ? "var(--err-fg)" : "var(--ok-fg)" }}>{hit ? `${hit} liquidated` : "All survive"}</span>
      </div>
      {slider("HYPE, kHYPE, stHYPE", hype, setHype)}
      {slider("BTC, ETH", btc, setBtc)}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {loans.map((l) => {
          const after = l.hf * l.factor;
          const dead = after < 1, warn = after < SAFE;
          // Repay that brings health back to SAFE at the dropped price (health scales inversely with debt).
          const repay = warn ? l.debtUsd * (1 - after / SAFE) : 0;
          // Uniform drop on the volatile part that takes health to 1: 1 − (1 − d·exposure)·hf = 0.
          const liqAt = l.exposure > 0 ? Math.min(100, ((1 - 1 / l.hf) / l.exposure) * 100) : 100;
          // Odds of touching that drop within 30 days at the collateral's recent volatility (BTC/ETH: the more volatile of the two).
          const sigma = l.fam === "hype" ? volOf("HYPE") : l.fam === "btceth" ? Math.max(volOf("BTC"), volOf("ETH")) : 0;
          const odds = sigma && liqAt < 100 ? liqChance(1, 1 - liqAt / 100, sigma, 30) : null;
          return (
            <div key={l.key} style={{ background: dead ? "var(--err-bg)" : warn ? "var(--warn-bg)" : "var(--surface-2)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                <span style={{ fontWeight: 600 }}>{l.label}</span>
                <span className="num">{l.hf > 99 ? ">99" : l.hf.toFixed(2)} → <b style={{ color: dead ? "var(--err-fg)" : warn ? "var(--warn-fg)" : "var(--ok-fg)" }}>{dead ? "liquidated" : after.toFixed(2)}</b></span>
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                {warn ? <>Repay about <b className="num">{usd(repay, repay >= 10_000)}</b> now to stay above {SAFE} at this drop.</> : <>Liquidation if its collateral falls about {Math.round(liqAt)}%.</>}
              </div>
              {odds != null && <div style={{ fontSize: 12, color: odds >= 0.1 ? "var(--err-fg)" : odds >= 0.02 ? "var(--warn-fg)" : "var(--ink-2)" }}>Chance of liquidation in 30 days at recent volatility: <b className="num">{chanceWords(odds)}</b></div>}
            </div>
          );
        })}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Estimate: assumes stablecoin debt and unchanged liquidation settings. Real prices move together and oracles can lag. Odds use the last 60 days of daily moves; real crashes are sharper, so read them as a floor.</p>
    </div>
  );
}
