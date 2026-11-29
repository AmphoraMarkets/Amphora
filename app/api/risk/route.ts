import { NextResponse, after } from "next/server";
import { recordRisk } from "@/lib/history";
import { loadRisk } from "@/lib/riskdata";
import { MAX_LTV, MIN_DEPTH_USD, LIQ_BUFFER } from "@/lib/risk";

export const revalidate = 10;

/** Public Risk API: safe LTV per asset from live HyperCore order-book depth. */
export async function GET() {
  try {
    const rows = await loadRisk();
    after(() => recordRisk(rows).catch(() => {}));
    return NextResponse.json(
      {
        method: { source: "HyperCore L2 order book (bids)", depthBand: "-2% from mid", curve: "ltv = 0.30 + 0.12 * log10(depth2 / 50,000)", maxLtv: MAX_LTV, minDepthUsd: MIN_DEPTH_USD, liquidationBuffer: LIQ_BUFFER },
        assets: rows,
        updatedAt: Date.now()
      },
      { headers: { "cache-control": "public, s-maxage=10, stale-while-revalidate=30", "access-control-allow-origin": "*" } }
    );
  } catch (e) {
    return NextResponse.json({ error: "Risk data unavailable", detail: String(e) }, { status: 502 });
  }
}
