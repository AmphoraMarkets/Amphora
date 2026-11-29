import { NextResponse, after } from "next/server";
import { recordRates } from "@/lib/rateHistory";
import { reserveStatuses } from "@/lib/onchain";
import { AAVE_MARKETS, BORROW_TOKENS } from "@/lib/aave";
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
    const [rows, st] = await Promise.all([loadLenderData(), reserveStatuses().catch(() => null)]);
    after(() => recordRates(rows).catch(() => {}));
    const quotes = quotesFor(rows, c, b).map((q) => {
      if (q.lender.id === "felix") return { ...q, open: true, direct: (c === "HYPE" || c === "kHYPE" || c === "BTC") && b === "feUSD" };
      if (!(q.lender.id in AAVE_MARKETS) || !st) return { ...q, open: true, direct: false };
      const col = st.get(`${q.lender.id}:collateral:${c}`), bor = st.get(`${q.lender.id}:borrow:${b}`);
      const open = !!col?.open && !!bor?.open;
      return { ...q, open, status: open ? undefined : `${!col?.open ? c : b} ${(!col?.open ? col?.reason : bor?.reason) ?? "unavailable"}`, direct: open && b in BORROW_TOKENS };
    }).sort((x, y) => Number(y.open) - Number(x.open) || x.borrowApy - y.borrowApy);
    return NextResponse.json(
      { collateral: c, borrow: b, quotes, supply: supplyApys(rows).slice(0, 6), source: "DefiLlama yields API", updatedAt: Date.now() },
      { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch (e) {
    return NextResponse.json({ error: "Lender data unavailable", detail: String(e) }, { status: 502 });
  }
}
