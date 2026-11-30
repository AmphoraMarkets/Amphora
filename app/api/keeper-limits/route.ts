import { NextResponse } from "next/server";
import { pauseState } from "@/lib/killSwitch";

export const dynamic = "force-dynamic";

/** Public: whether keepers are paused and the guarded-launch limit, so the app can say what automation covers. */
export async function GET(req: Request) {
  const p = await pauseState();
  const user = new URL(req.url).searchParams.get("user")?.toLowerCase() ?? "";
  const canary = !!p.canary?.length;
  // The list itself is never published; a wallet only learns whether it is on it.
  const allowed = !canary || (!!user && p.canary!.some((a) => a.toLowerCase() === user));
  return NextResponse.json({ paused: p.paused, maxUsd: p.maxUsd ?? null, canary, allowed }, { headers: { "cache-control": user ? "private, no-store" : "public, s-maxage=60" } });
}
