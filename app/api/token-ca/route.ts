import { NextResponse } from "next/server";
import { tokenCa } from "@/lib/tokenCa";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The $AMPHORA contract address once it exists, else null. Cached at the edge: briefly before launch, long after. */
export async function GET() {
  const t = await tokenCa().catch(() => null);
  const body = t ? { address: t.address, symbol: t.symbol || "AMPHORA" } : { address: null };
  return NextResponse.json(body, { headers: { "cache-control": t ? "public, s-maxage=3600, stale-while-revalidate=86400" : "public, s-maxage=30, stale-while-revalidate=30" } });
}
