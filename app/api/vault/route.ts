import { NextResponse } from "next/server";
import { vaultPlan, AMPHORA_VAULT } from "@/lib/curator";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Amphora USDC vault: the policy's target book at a given size (?size=USD, default $1M) and the vault address once live. */
export async function GET(req: Request) {
  const size = Math.min(1e9, Math.max(10_000, Number(new URL(req.url).searchParams.get("size")) || 1_000_000));
  const p = await vaultPlan(size);
  return NextResponse.json({
    vault: AMPHORA_VAULT || null, sizeUsd: p.sizeUsd, blendedApy: p.blendedApy, idleUsd: p.idleUsd,
    markets: p.rows.map((r) => ({ id: r.market.id, params: r.market.params, collateral: r.market.collateral.symbol, lltv: r.market.lltv, grade: r.grade, capUsd: Math.round(r.capUsd), targetUsd: Math.round(r.targetUsd), supplyApy: r.supplyApy, reason: r.reason })),
    skipped: p.skipped.map((s) => ({ id: s.market.id, collateral: s.market.collateral.symbol, lltv: s.market.lltv, reason: s.reason }))
  }, { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1200" } });
}
