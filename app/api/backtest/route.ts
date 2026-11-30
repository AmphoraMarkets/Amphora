import { NextResponse } from "next/server";
import { backtest } from "@/lib/backtest";
import { BORROWS, COLLATERALS, type BorrowKey, type CollateralKey } from "@/lib/rates";

export const maxDuration = 60;

/** Replay a loan over the last 30/60/90 days on every lender: ?collateral=HYPE&borrow=USDC&amount=100&ltv=0.5&days=90 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const c = (q.get("collateral") ?? "HYPE") as CollateralKey, b = (q.get("borrow") ?? "USDC") as BorrowKey;
  const amount = Number(q.get("amount") ?? 100), ltv = Number(q.get("ltv") ?? 0.4), days = Number(q.get("days") ?? 90);
  if (!(c in COLLATERALS) || !(b in BORROWS) || !(amount > 0 && amount < 1e9) || !(ltv > 0 && ltv < 0.95) || ![30, 60, 90].includes(days)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try { return NextResponse.json(await backtest(c, b, amount, ltv, days), { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1200" } }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message).slice(0, 200) }, { status: 502 }); }
}
