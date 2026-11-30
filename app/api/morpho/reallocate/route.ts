import { NextResponse } from "next/server";
import { reallocationPlan } from "@/lib/publicAllocator";

export const maxDuration = 60;

/** How much liquidity Morpho's Public Allocator can move into a market now: ?market=0x…&amount=<loan units, wei>. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const market = u.searchParams.get("market") ?? "";
  const amount = u.searchParams.get("amount") ?? "0";
  if (!/^0x[0-9a-fA-F]{64}$/.test(market) || !/^\d{1,40}$/.test(amount)) return NextResponse.json({ error: "Pass market (0x… id) and amount (integer loan-token units)" }, { status: 400 });
  try {
    return NextResponse.json(await reallocationPlan(market as `0x${string}`, BigInt(amount)), { headers: { "cache-control": "public, s-maxage=30" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message).slice(0, 200) }, { status: 502 });
  }
}
