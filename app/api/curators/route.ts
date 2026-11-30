import { NextResponse } from "next/server";
import { curators } from "@/lib/curators";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Morpho vault curators on HyperEVM: AUM, grade, exposure to weak or high-LLTV markets, paid vs shown yield, activity. */
export async function GET() {
  return NextResponse.json({ curators: await curators() }, { headers: { "cache-control": "public, s-maxage=900, stale-while-revalidate=1800" } });
}
