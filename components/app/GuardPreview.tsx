"use client";
import type { Preview } from "@/lib/guardPreview";
import { usd } from "@/lib/format";

/** Plain-language "what will happen" box shown before a guard is turned on. */
export function GuardPreview({ prev, asset, debtSymbol, ratioLabel, fmt, already, stop }: {
  prev: Preview | null; asset: string; debtSymbol: string; ratioLabel: string; fmt: (x: number) => string; already: boolean;
  stop?: { price: number; back: number; shortfall: boolean } | null;
}) {
  if (!prev && !stop) return null;
  const line: React.CSSProperties = { margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--ink-2)" };
  return (
    <div role="note" aria-label="What will happen" style={{ background: "var(--surface-2)", borderRadius: 12, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="label" style={{ fontSize: 11 }}>What will happen</div>
      {prev && (already
        ? <p style={line}>Your loan is already past this trigger: on the next check (within 5 minutes) the keeper sells about <b className="num">{prev.sellUnits.toFixed(prev.sellUnits < 10 ? 3 : 1)} {asset}</b> (<span className="num">{usd(prev.sellUsd, true)}</span>), repays {debtSymbol}, and your {ratioLabel} goes to about <b className="num">{fmt(prev.after)}</b>.</p>
        : <p style={line}>If {asset} falls to about <b className="num">{usd(prev.triggerPrice)}</b> (<span className="num">−{prev.dropPct.toFixed(1)}%</span>), the keeper sells about <b className="num">{prev.sellUnits.toFixed(prev.sellUnits < 10 ? 3 : 1)} {asset}</b> (<span className="num">{usd(prev.sellUsd, true)}</span>) to repay {debtSymbol}, and your {ratioLabel} goes back to about <b className="num">{fmt(prev.after)}</b>. Debt after: <span className="num">{usd(prev.debtAfter, true)}</span>.</p>)}
      {stop && <p style={line}>{stop.shortfall
        ? <>At a stop of <b className="num">{usd(stop.price)}</b> your {asset} would not cover the debt: the close would fail and the loan would stay open. Set the stop higher.</>
        : <>At a stop of <b className="num">{usd(stop.price)}</b> everything is sold, the {debtSymbol} debt is repaid and about <b className="num">{usd(stop.back, true)}</b> comes back to you.</>}</p>}
      <p style={{ ...line, fontSize: 12, color: "var(--muted)" }}>Estimate from today&apos;s position, assuming only the price moves. Real fills depend on the swap at that moment, within your price limit.</p>
    </div>
  );
}
