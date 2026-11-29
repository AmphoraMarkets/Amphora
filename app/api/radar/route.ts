import { NextResponse } from "next/server";
import { radar } from "@/lib/radar";

/** Loans near liquidation (Morpho, Felix) and recent Morpho liquidations on HyperEVM. */
export async function GET() {
  return NextResponse.json(await radar(), { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
