import { NextResponse } from "next/server";
import { pauseState } from "@/lib/killSwitch";

export const dynamic = "force-dynamic";

/** Public: whether keepers are paused and the guarded-launch limit, so the app can say what automation covers. */
export async function GET() {
  const p = await pauseState();
  return NextResponse.json({ paused: p.paused, maxUsd: p.maxUsd ?? null }, { headers: { "cache-control": "public, s-maxage=60" } });
}
