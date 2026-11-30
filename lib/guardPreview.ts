/**
 * What a guard would do, from the position as it is now, assuming only the collateral price moves (debt fixed in USD).
 * Used to show "if X falls to $P, the keeper sells N X and you end up at Y" before a borrower turns a guard on.
 *
 * Health-style ratios (Aave health factor, Felix ICR): ratio = collUsd · lt / debtUsd, protection sells x USD of
 * collateral and repays x of debt: (collUsd·lt − x·lt) / (debtUsd − x) = target ⇒ x = (target·D − S) / (target − lt).
 * LTV (Morpho): ltv = debt / collUsd, protection to a lower target: x = (D − target·C) / (1 − target).
 */
export type Preview = { triggerPrice: number; dropPct: number; sellUnits: number; sellUsd: number; after: number; debtAfter: number };

export function ratioPreview(o: { collUsd: number; debtUsd: number; price: number; lt: number; trigger: number; target: number }): Preview | null {
  const { collUsd: C, debtUsd: D, price, lt, trigger, target } = o;
  if (!(C > 0 && D > 0 && price > 0 && lt > 0 && target > lt)) return null;
  const now = (C * lt) / D;
  const f = Math.min(1, trigger / now); // price factor at which the ratio reaches the trigger
  const S = C * f * lt;
  const x = Math.max(0, (target * D - S) / (target - lt));
  const p = price * f;
  return { triggerPrice: p, dropPct: (1 - f) * 100, sellUnits: x / p, sellUsd: x, after: (S - x * lt) / (D - x), debtAfter: D - x };
}

export function ltvPreview(o: { collUsd: number; debtUsd: number; price: number; trigger: number; target: number }): Preview | null {
  const { collUsd: C, debtUsd: D, price, trigger, target } = o;
  if (!(C > 0 && D > 0 && price > 0 && target < 1)) return null;
  const now = D / C;
  const f = Math.min(1, now / trigger);
  const Cf = C * f;
  const x = Math.max(0, (D - target * Cf) / (1 - target));
  const p = price * f;
  return { triggerPrice: p, dropPct: (1 - f) * 100, sellUnits: x / p, sellUsd: x, after: (D - x) / (Cf - x), debtAfter: D - x };
}

/** What a stop at `stop` returns: the collateral sold at the stop price (minus slippage) after repaying all debt. */
export function stopPreview(o: { collUnits: number; debtUsd: number; stop: number; slippagePct: number }) {
  const gross = o.collUnits * o.stop * (1 - o.slippagePct / 100);
  return { back: Math.max(0, gross - o.debtUsd), shortfall: gross < o.debtUsd };
}
