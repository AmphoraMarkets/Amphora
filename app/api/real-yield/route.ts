import { NextResponse } from "next/server";
import { realYield } from "@/lib/realYield";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** What HyperEVM vaults and pools actually paid over 7, 30 and 90 days, next to the APY they showed. */
export async function GET() {
  return NextResponse.json({ rows: await realYield() }, { headers: { "cache-control": "public, s-maxage=900, stale-while-revalidate=1800" } });
}
