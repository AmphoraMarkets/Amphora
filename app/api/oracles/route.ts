import { NextResponse } from "next/server";
import { oracleIncidents, readOracles } from "@/lib/oracles";

export const revalidate = 120;
export const maxDuration = 60;

/** Every lender oracle Amphora watches on HyperEVM, compared with Hyperliquid, plus open and past incidents. */
export async function GET() {
  const [rows, incidents] = await Promise.all([readOracles(), oracleIncidents()]);
  return NextResponse.json({ at: new Date().toISOString(), oracles: rows, incidents }, { headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=300" } });
}
