import { NextResponse } from "next/server";
import { readIncidents } from "@/lib/incidents";

export const dynamic = "force-dynamic";

/** Incidents Amphora detected on HyperEVM lenders (large liquidations, oracles far off, bad debt jumps). */
export async function GET() {
  return NextResponse.json({ incidents: await readIncidents() }, { headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=300" } });
}
