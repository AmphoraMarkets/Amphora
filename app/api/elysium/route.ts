import { NextResponse } from "next/server";
import { loadElysiumTokens } from "@/lib/elysium";

export const revalidate = 300;

/** Elysium tokens with liquidity and an estimated collateral grade. */
export async function GET() {
  try {
    const tokens = await loadElysiumTokens();
    return NextResponse.json({ tokens, source: "GeckoTerminal", updatedAt: Date.now() }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600", "access-control-allow-origin": "*" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
