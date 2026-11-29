"use client";
import type { ClearinghouseState } from "@/lib/hl";
import type { LenderPosition } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import type { MorphoPosition } from "@/lib/morpho";

type Item = { label: string; side: "fall" | "rise"; move: number };
const fmt = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

/**
 * One view of everything that can liquidate: loans (on a price fall) and Hyperliquid perps (longs on a fall, shorts
 * on a rise), ordered by how small a move triggers each. Assumes loan collateral moves with the market.
 */
export default function CombinedRisk({ perps, mids, positions = [], felix = [], morpho = [] }: { perps?: ClearinghouseState; mids: Record<string, number>; positions?: LenderPosition[]; felix?: FelixTrove[]; morpho?: MorphoPosition[] }) {
  const items: Item[] = [
    ...positions.filter((p) => p.debtUsd > 1 && p.healthFactor).map((p) => ({ label: `${p.name} loan`, side: "fall" as const, move: Math.max(0, 1 - 1 / (p.healthFactor as number)) })),
    ...felix.filter((t) => t.debt > 0).map((t) => ({ label: `Felix ${t.branch} trove`, side: "fall" as const, move: Math.max(0, 1 - 1 / t.healthFactor) })),
    ...morpho.filter((l) => l.debt > 0 && l.healthFactor).map((l) => ({ label: `Morpho ${l.market.collateral.symbol}/${l.market.loan.symbol}`, side: "fall" as const, move: Math.max(0, 1 - 1 / (l.healthFactor as number)) })),
    ...(perps?.assetPositions ?? []).flatMap(({ position: p }) => {
      const liq = p.liquidationPx ? Number(p.liquidationPx) : null, mark = mids[p.coin] ?? Number(p.entryPx);
      if (!liq || !mark) return [];
      const long = Number(p.szi) > 0;
      return [{ label: `${p.coin} perp ${long ? "long" : "short"}`, side: long ? "fall" as const : "rise" as const, move: Math.abs(mark - liq) / mark }];
    })
  ];
  const hasPerps = items.some((i) => i.label.includes("perp"));
  if (items.length < 2 || !hasPerps) return null;
  const fall = items.filter((i) => i.side === "fall").sort((a, b) => a.move - b.move);
  const rise = items.filter((i) => i.side === "rise").sort((a, b) => a.move - b.move);
  const worst = Math.min(...items.map((i) => i.move));
  const tone = worst < 0.1 ? ["var(--err-bg)", "var(--err-fg)"] : worst < 0.25 ? ["var(--warn-bg)", "var(--warn-fg)"] : ["var(--ok-bg)", "var(--ok-fg)"];
  const col = (title: string, list: Item[], sign: string) => (
    <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>{title}</div>
      {list.length ? list.slice(0, 4).map((i) => (
        <div key={i.label} className="num" style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}><span>{i.label}</span><b>{sign}{fmt(i.move)}</b></div>
      )) : <div style={{ fontSize: 13, color: "var(--muted)" }}>Nothing</div>}
    </div>
  );
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="label">Loans + perps, together</div>
        <span className="pill num" style={{ background: tone[0], color: tone[1] }}>first liquidation at {fmt(worst)}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
        {col("If prices fall", fall, "−")}
        {col("If prices rise", rise, "+")}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Perp liquidation prices come from Hyperliquid; loan thresholds assume their collateral moves with the market. Borrowed USDC sent to perps backs margin there, not the loan.</p>
    </div>
  );
}
