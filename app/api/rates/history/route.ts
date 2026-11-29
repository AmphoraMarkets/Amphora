import { NextResponse } from "next/server";
import { BORROWS, type BorrowKey } from "@/lib/rates";
import { rateSeries } from "@/lib/rateHistory";

/** Borrow APY history (percent) per lender for one borrow asset, up to 30 days. */
export async function GET(req: Request) {
  const b = (new URL(req.url).searchParams.get("borrow") ?? "USDC") as BorrowKey;
  if (!(b in BORROWS)) return NextResponse.json({ error: "Unsupported borrow asset" }, { status: 400 });
  return NextResponse.json({ borrow: b, series: await rateSeries(b) }, { headers: { "cache-control": "public, s-maxage=300" } });
}
