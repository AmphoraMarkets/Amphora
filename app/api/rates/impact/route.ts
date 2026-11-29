import { NextResponse } from "next/server";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS } from "@/lib/aave";
import { morphoMarkets } from "@/lib/morphoApi";
import { aaveImpact, morphoImpact, type Impact } from "@/lib/rateImpact";
import { BORROWS, COLLATERALS, type BorrowKey, type CollateralKey } from "@/lib/rates";

export const maxDuration = 30;

/**
 * Borrow APY before and after a borrow of `amount` (in the borrow asset) on each lender with a variable rate:
 * `/api/rates/impact?collateral=HYPE&borrow=USDC&amount=50000`. Felix troves use a rate the borrower sets, so they
 * are not moved by size and are left out.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const c = (q.get("collateral") ?? "HYPE") as CollateralKey, b = (q.get("borrow") ?? "USDC") as BorrowKey;
  const amount = Number(q.get("amount") ?? 0);
  if (!(c in COLLATERALS) || !(b in BORROWS) || !(amount > 0) || amount > 1e9) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const out: Record<string, Impact> = {};
  const jobs: Promise<void>[] = [];
  if (b in BORROW_TOKENS) for (const id of Object.keys(AAVE_MARKETS)) jobs.push(aaveImpact(id, b, amount).then((r) => { if (r) out[id] = r; }).catch(() => {}));
  const col = COLLATERAL_TOKENS[c], bor = BORROW_TOKENS[b];
  if (col && bor) jobs.push(morphoMarkets().then(async (mm) => {
    const m = mm.filter((x) => x.collateral.address.toLowerCase() === col.address.toLowerCase() && x.loan.address.toLowerCase() === bor.address.toLowerCase() && x.liquidityUsd >= 50_000).sort((x, y) => x.borrowApy - y.borrowApy)[0];
    if (m) { const r = await morphoImpact(m, amount); if (r) out.morpho = r; }
  }).catch(() => {}));
  await Promise.all(jobs);
  return NextResponse.json({ collateral: c, borrow: b, amount, impact: out }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
}
