import { NextResponse } from "next/server";
import { isSwapToken, swapQuote } from "@/lib/swap";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const tokenIn = p.get("tokenIn") ?? "", tokenOut = p.get("tokenOut") ?? "", amountIn = p.get("amountIn") ?? "";
  if (!isSwapToken(tokenIn) || !isSwapToken(tokenOut) || tokenIn.toLowerCase() === tokenOut.toLowerCase() || !/^\d{1,40}$/.test(amountIn) || amountIn === "0") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    return NextResponse.json(await swapQuote(tokenIn as `0x${string}`, tokenOut as `0x${string}`, BigInt(amountIn)), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 502 });
  }
}
