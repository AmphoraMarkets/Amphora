import { NextResponse } from "next/server";
import { grades, gradeHistory } from "@/lib/grades";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A–D safety grades for HyperEVM lenders and Morpho markets, with the checks behind them and daily scores. */
export async function GET() {
  const [now, history] = await Promise.all([grades(), gradeHistory()]);
  return NextResponse.json({ grades: now, history }, { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1200" } });
}
