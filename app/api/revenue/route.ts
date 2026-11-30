import { NextResponse } from "next/server";
import { revenue } from "@/lib/revenue";

export const dynamic = "force-dynamic";

/** Amphora's revenue ledger (keeper earnings with gas cost), vault fee accrued and keeper wallet balance. */
export async function GET() {
  return NextResponse.json(await revenue(), { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
