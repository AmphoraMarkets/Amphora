import { NextResponse } from "next/server";
import { liquidatorStats } from "@/lib/liquidators";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Morpho liquidations on HyperEVM by liquidator and market over ?days=30 (7–180), with bad-debt liquidations. */
export async function GET(req: Request) {
  const d = Math.min(180, Math.max(7, Number(new URL(req.url).searchParams.get("days")) || 30));
  return NextResponse.json(await liquidatorStats(d), { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1200" } });
}
