import { NextResponse } from "next/server";
import { spPools, spPositions } from "@/lib/felixSp";

export const dynamic = "force-dynamic";

/** Felix Stability Pools: deposits, interest APY and collateral held per branch; ?user= adds that wallet's deposits and gains. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user");
  const [pools, positions] = await Promise.all([spPools(), user && /^0x[0-9a-fA-F]{40}$/.test(user) ? spPositions(user as `0x${string}`) : Promise.resolve([])]);
  return NextResponse.json({ pools, positions }, { headers: { "cache-control": user ? "no-store" : "public, s-maxage=300" } });
}
