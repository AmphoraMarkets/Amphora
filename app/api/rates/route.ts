import { NextResponse } from "next/server";
import { BORROWS, COLLATERALS, loadLenderData, quotesFor, supplyApys, type BorrowKey, type CollateralKey } from "@/lib/rates";

export const revalidate = 300;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const c = (url.searchParams.get("collateral") ?? "HYPE") as CollateralKey;
  const b = (url.searchParams.get("borrow") ?? "USDC") as BorrowKey;
  if (!(c in COLLATERALS) || !(b in BORROWS)) {
    return NextResponse.json({ error: "Unsupported collateral or borrow asset" }, { status: 400 });
  }
  try {
    const rows = await loadLenderData();
    return NextResponse.json(
      { collateral: c, borrow: b, quotes: quotesFor(rows, c, b), supply: supplyApys(rows).slice(0, 6), source: "DefiLlama yields API", updatedAt: Date.now() },
      { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch (e) {
    return NextResponse.json({ error: "Lender data unavailable", detail: String(e) }, { status: 502 });
  }
}
