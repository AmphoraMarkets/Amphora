import { NextResponse } from "next/server";
import { cascade } from "@/lib/cascade";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Collateral HyperEVM lenders would sell if HYPE, BTC or ETH fell 5–50%, next to Hyperliquid bid depth. */
export async function GET() {
  return NextResponse.json(await cascade(), { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1200" } });
}
