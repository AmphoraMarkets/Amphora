import { NextResponse } from "next/server";
import { isSwapToken, swapBuild, type RouteSummary } from "@/lib/swap";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { routeSummary?: RouteSummary; sender?: string; slippageBps?: number } | null;
  if (!b?.routeSummary || !/^0x[0-9a-fA-F]{40}$/.test(b.sender ?? "") || !isSwapToken(b.routeSummary.tokenIn) || !isSwapToken(b.routeSummary.tokenOut)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const slip = Math.min(300, Math.max(5, Math.round(b.slippageBps ?? 50)));
  try {
    return NextResponse.json(await swapBuild(b.routeSummary, b.sender as `0x${string}`, slip), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 502 });
  }
}
