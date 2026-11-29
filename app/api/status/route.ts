import { NextResponse } from "next/server";
import { overall, runChecks, statusHistory } from "@/lib/status";

export const revalidate = 60;
export const maxDuration = 30;

/** Public status of every dependency Amphora uses, plus open and recent incidents. Cached for a minute. */
export async function GET() {
  const [checks, inc] = await Promise.all([runChecks(), statusHistory()]);
  return NextResponse.json({ status: overall(checks), at: new Date().toISOString(), checks, incidents: inc }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
}
