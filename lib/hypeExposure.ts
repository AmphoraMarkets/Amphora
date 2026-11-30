import type { LenderPosition } from "./aave";
import type { FelixTrove } from "./felix";
import type { MorphoPosition } from "./morpho";

/** HYPE and its liquid-staking tokens: collateral in any of these moves with the HYPE price. */
export const HYPE_FAMILY = /^(W?HYPE|kHYPE|stHYPE|wstHYPE|beHYPE|haHYPE|vkHYPE|LHYPE|hbHYPE|mHYPE|WHLP)$/i;

export type ExposureLine = { venue: string; symbol: string; usd: number };

/**
 * USD value of HYPE-linked collateral across a wallet's loans, and the debt it backs. A loan's HYPE risk is the
 * collateral: if HYPE falls, health falls. A perp short of the same size offsets that move.
 */
export function hypeExposure(d: { positions?: LenderPosition[]; morpho?: MorphoPosition[]; felix?: FelixTrove[] }, mid: number) {
  const lines: ExposureLine[] = [];
  for (const p of d.positions ?? []) {
    for (const s of p.supplied) if (s.collateral && HYPE_FAMILY.test(s.symbol) && s.amount > 0) lines.push({ venue: p.name, symbol: s.symbol, usd: s.amount * mid });
  }
  for (const m of d.morpho ?? []) if (HYPE_FAMILY.test(m.market.collateral.symbol) && m.debt > 0) lines.push({ venue: "Morpho", symbol: m.market.collateral.symbol, usd: m.collateralUsd });
  for (const f of d.felix ?? []) if (/HYPE/i.test(f.branch)) lines.push({ venue: "Felix", symbol: f.branch, usd: f.collUsd });
  const usd = lines.reduce((a, l) => a + l.usd, 0);
  return { lines, usd, hype: mid > 0 ? usd / mid : 0 };
}
