import { NextResponse } from "next/server";
import { pendingChanges } from "@/lib/pending";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Changes queued behind Morpho vault timelocks on HyperEVM (caps, new markets, removals, timelock, guardian). */
export async function GET() {
  return NextResponse.json({ pending: await pendingChanges() }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
