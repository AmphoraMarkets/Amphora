import { NextResponse } from "next/server";
import { badDebt, badDebtHistory } from "@/lib/badDebt";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Bad debt on HyperLend, HypurrFi and Morpho (HyperEVM) from Amphora's borrower index, with the daily trend. */
export async function GET() {
  const [now, history] = await Promise.all([badDebt(), badDebtHistory()]);
  return NextResponse.json({ ...now, history }, { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1200" } });
}
