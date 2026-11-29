import { NextResponse } from "next/server";
import { BORROWS, type BorrowKey } from "@/lib/rates";
import { LEND_ASSETS, type LendAsset } from "@/lib/lend";
import { rateSeries, supplySeries } from "@/lib/rateHistory";

/**
 * Rate history recorded by Amphora every 30 minutes (percent APY), up to 90 days.
 * `?borrow=USDC` → borrow APY per lender (HYPE collateral). `?supply=USDC|USDT0|HYPE` → supply APY per pool or vault.
 * `&days=7|30|90` (default 30).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const days = Math.max(1, Math.min(90, Number(q.get("days") ?? 30) || 30));
  const headers = { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" };
  const supply = q.get("supply");
  if (supply) {
    if (!(supply in LEND_ASSETS)) return NextResponse.json({ error: "Unsupported asset" }, { status: 400 });
    return NextResponse.json({ supply, days, series: await supplySeries(supply as LendAsset, days) }, { headers });
  }
  const b = (q.get("borrow") ?? "USDC") as BorrowKey;
  if (!(b in BORROWS)) return NextResponse.json({ error: "Unsupported borrow asset" }, { status: 400 });
  return NextResponse.json({ borrow: b, days, series: await rateSeries(b, days) }, { headers });
}
