import { NextResponse } from "next/server";
import { loadCoin } from "@/lib/riskdata";

export const revalidate = 10;

/** Public Risk API for one asset. */
export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const coin = decodeURIComponent((await params).coin).toUpperCase();
  const cors = { "access-control-allow-origin": "*" };
  try {
    const row = await loadCoin(coin);
    if (!row) return NextResponse.json({ error: "Unknown market" }, { status: 404, headers: cors });
    return NextResponse.json({ asset: row, updatedAt: Date.now() }, { headers: { ...cors, "cache-control": "public, s-maxage=10, stale-while-revalidate=30" } });
  } catch (e) {
    return NextResponse.json({ error: "Risk data unavailable", detail: String(e) }, { status: 502, headers: cors });
  }
}
