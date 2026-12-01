import { NextResponse, after } from "next/server";
import { recordRates } from "@/lib/rateHistory";
import { reserveStatuses } from "@/lib/onchain";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS } from "@/lib/aave";
import { morphoMarkets } from "@/lib/morphoApi";
import { eulerQuote } from "@/lib/euler";
import { BORROWS, COLLATERALS, LENDERS, loadLenderData, quotesFor, supplyApys, type BorrowKey, type CollateralKey } from "@/lib/rates";

export const revalidate = 300;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const c = (url.searchParams.get("collateral") ?? "HYPE") as CollateralKey;
  const b = (url.searchParams.get("borrow") ?? "USDC") as BorrowKey;
  if (!(c in COLLATERALS) || !(b in BORROWS)) {
    return NextResponse.json({ error: "Unsupported collateral or borrow asset" }, { status: 400 });
  }
  try {
    const col = COLLATERAL_TOKENS[c], bor = BORROW_TOKENS[b];
    const [rows, st, mm, eu] = await Promise.all([
      loadLenderData(), reserveStatuses().catch(() => null), morphoMarkets().catch(() => null),
      col && bor ? eulerQuote(col.address, bor.address).catch(() => null) : Promise.resolve(null)
    ]);
    // Live Morpho market (on-chain rate and liquidity) for this exact pair, so the borrow can run from the wallet.
    const morpho = mm && col && bor ? mm
      .filter((m) => m.collateral.address.toLowerCase() === col.address.toLowerCase() && m.loan.address.toLowerCase() === bor.address.toLowerCase() && m.liquidityUsd >= 50_000)
      .sort((x, y) => x.borrowApy - y.borrowApy)[0] : undefined;
    after(() => recordRates(rows).catch(() => {}));
    const base = quotesFor(rows, c, b).filter((q) => q.lender.id !== "euler");
    // Euler: borrow LTV and cash read from the vault itself.
    if (eu) base.push({ lender: LENDERS["euler-v2"], borrowApy: eu.borrowApy, maxLtv: eu.ltvBorrow || eu.ltvLiq, liquidityUsd: eu.liquidityUsd, borrowSymbol: b, open: eu.open, status: eu.open ? undefined : eu.ltvBorrow === 0 ? "Euler has set new borrowing to 0% LTV here" : "no liquidity", note: `${eu.symbol} vault · liquidation at ${Math.round(eu.ltvLiq * 100)}% LTV` });
    if (morpho && !base.some((q) => q.lender.id === "morpho")) base.push({ lender: LENDERS["morpho-blue"], borrowApy: morpho.borrowApy, maxLtv: morpho.lltv, liquidityUsd: morpho.liquidityUsd, borrowSymbol: b });
    const quotes = base.map((q) => {
      if (q.lender.id === "morpho") return morpho
        ? { ...q, borrowApy: morpho.borrowApy, maxLtv: morpho.lltv, liquidityUsd: morpho.liquidityUsd, note: `isolated market · liquidation at ${Math.round(morpho.lltv * 100)}% LTV`, market: morpho, open: true, direct: true }
        : { ...q, open: true, direct: false };
      if (q.lender.id === "euler") return { ...q, direct: false };
      if (q.lender.id === "felix") return { ...q, open: true, direct: (c === "HYPE" || c === "kHYPE" || c === "BTC") && b === "feUSD" };
      if (!(q.lender.id in AAVE_MARKETS) || !st) return { ...q, open: true, direct: false };
      const col = st.get(`${q.lender.id}:collateral:${c}`), bor = st.get(`${q.lender.id}:borrow:${b}`);
      const open = !!col?.open && !!bor?.open;
      // A borrow cap close to full limits a loan as much as missing cash does: quote the smaller of the two.
      const capped = open && bor?.room != null && (!(q.liquidityUsd > 0) || bor.room < q.liquidityUsd);
      return { ...q, ...(capped ? { liquidityUsd: bor!.room!, note: [q.note, `borrow cap: ${Math.round(bor!.room!).toLocaleString("en-US")} ${b} left`].filter(Boolean).join(" · ") } : {}), open, status: open ? undefined : `${!col?.open ? c : b} ${(!col?.open ? col?.reason : bor?.reason) ?? "unavailable"}`, direct: open && b in BORROW_TOKENS };
    }).sort((x, y) => Number(y.open) - Number(x.open) || x.borrowApy - y.borrowApy);
    return NextResponse.json(
      { collateral: c, borrow: b, quotes, supply: supplyApys(rows).slice(0, 6), source: "DefiLlama yields API", updatedAt: Date.now() },
      { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch (e) {
    return NextResponse.json({ error: "Lender data unavailable", detail: String(e) }, { status: 502 });
  }
}
