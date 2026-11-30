import { NextResponse } from "next/server";
import { splitBorrow } from "@/lib/splitBorrow";
import { BORROWS, COLLATERALS, type BorrowKey, type CollateralKey } from "@/lib/rates";

export const maxDuration = 30;

/** Cheapest split of one borrow across lenders: ?collateral=HYPE&borrow=USDC&amount=500000&ltv=0.4 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const c = (q.get("collateral") ?? "HYPE") as CollateralKey, b = (q.get("borrow") ?? "USDC") as BorrowKey;
  const amount = Number(q.get("amount") ?? 0), ltv = Number(q.get("ltv") ?? 0.35);
  if (!(c in COLLATERALS) || !(b in BORROWS) || !(amount > 0) || amount > 1e9 || !(ltv > 0 && ltv < 0.95)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try { return NextResponse.json(await splitBorrow(c, b, amount, ltv), { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message).slice(0, 200) }, { status: 502 }); }
}
