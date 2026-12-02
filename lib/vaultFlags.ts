import type { MorphoVault } from "./morpho";
import type { RiskRow } from "./risk";

const COIN: Record<string, string> = { BTC: "BTC", ETH: "ETH", WHYPE: "HYPE", KHYPE: "HYPE", WSTHYPE: "HYPE", BEHYPE: "HYPE", LSTHYPE: "HYPE", HBHYPE: "HYPE", UBTC: "BTC", UETH: "ETH", HYPE: "HYPE", USOL: "SOL", SOL: "SOL" };
export const riskCoin = (sym: string) => COIN[sym.toUpperCase()] ?? null;

export type Flag = { level: "warn" | "info"; text: string };

/** Plain-language risk notes for a Morpho vault, from its live allocation and Amphora's depth-based safe LTVs. */
export function vaultFlags(v: MorphoVault, risk: RiskRow[]): Flag[] {
  const f: Flag[] = [];
  if (v.liquidShare != null && v.liquidShare < 0.1) f.push({ level: "warn", text: `Only ${(v.liquidShare * 100).toFixed(1)}% can be withdrawn right now: most deposits are lent out.` });
  if (v.roomUsd != null && v.roomUsd < 10) f.push({ level: "info", text: "Full: the curator's caps are reached, so new deposits are refused." });
  const alloc = (v.alloc ?? []).filter((a) => a.collateral !== "idle");
  const top = alloc[0];
  if (top && top.share > 0.6) f.push({ level: "warn", text: `${Math.round(top.share * 100)}% sits in one market (${top.collateral} collateral): little diversification.` });
  const highLltv = alloc.filter((a) => a.lltv >= 0.915).reduce((s, a) => s + a.share, 0);
  if (highLltv > 0.3) f.push({ level: "warn", text: `${Math.round(highLltv * 100)}% is lent against collateral at 91.5% LLTV or more: thin buffers before bad debt.` });
  for (const a of alloc) {
    if (a.share > 0.2 && a.utilization > 0.95) f.push({ level: "warn", text: `${a.collateral} market is ${Math.round(a.utilization * 100)}% borrowed: withdrawals from it depend on repayments.` });
    const coin = riskCoin(a.collateral);
    const row = coin ? risk.find((r) => r.coin === coin) : null;
    if (a.share > 0.05 && !row) f.push({ level: "info", text: `${a.collateral}: Amphora has no order-book depth data for this collateral, so its liquidation risk is not scored.` });
    if (row && a.share > 0.05 && a.lltv > row.liqThreshold + 0.05) f.push({ level: "warn", text: `${a.collateral} at ${Math.round(a.lltv * 100)}% LLTV is well above Amphora's depth-based liquidation line (${Math.round(row.liqThreshold * 100)}%) for ${coin}.` });
  }
  if (v.fee != null && v.fee > 0.15) f.push({ level: "info", text: `Performance fee ${Math.round(v.fee * 100)}% of interest.` });
  if (!v.alloc) f.push({ level: "info", text: "Per-market detail could not be read for this vault right now." });
  return f;
}
