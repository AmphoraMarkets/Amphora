import { NextResponse } from "next/server";
import { pendleMarkets, ptHoldings } from "@/lib/pendle";

/** Pendle fixed-yield markets on HyperEVM, plus a wallet's PT balances when ?user= is given. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user");
  try {
    if (user) {
      if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
      return NextResponse.json({ holdings: await ptHoldings(user as `0x${string}`) }, { headers: { "cache-control": "private, max-age=15" } });
    }
    return NextResponse.json({ markets: await pendleMarkets() }, { headers: { "cache-control": "public, s-maxage=300" } });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 502 });
  }
}
