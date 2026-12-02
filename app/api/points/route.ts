import { NextResponse } from "next/server";
import { pointsOf } from "@/lib/points";
import { tokenLive } from "@/lib/token";

export const dynamic = "force-dynamic";

/** Amphora Points for one wallet. Answers 404 until the token page is live. */
export async function GET(req: Request) {
  if (!tokenLive()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const a = new URL(req.url).searchParams.get("address") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  return NextResponse.json(await pointsOf(a), { headers: { "cache-control": "public, s-maxage=300" } });
}
