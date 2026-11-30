import { NextResponse } from "next/server";
import { queue, troveRisk } from "@/lib/felixRedemption";
import type { FelixBranch } from "@/lib/felix";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Felix redemption queue: ?branch=HYPE|BTC|kHYPE gives debt by interest rate; adding &id=<troveId> gives that trove's risk. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const branch = q.get("branch") as FelixBranch;
  if (!["HYPE", "BTC", "kHYPE"].includes(branch)) return NextResponse.json({ error: "branch must be HYPE, BTC or kHYPE" }, { status: 400 });
  const id = q.get("id");
  if (id) { if (!/^\d{1,80}$/.test(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 }); const r = await troveRisk(branch, id); return r ? NextResponse.json(r) : NextResponse.json({ error: "Unknown trove" }, { status: 404 }); }
  const qq = await queue(branch);
  return NextResponse.json({ branch, troves: qq.troves.length, totalDebt: qq.totalDebt, buckets: qq.buckets }, { headers: { "cache-control": "public, s-maxage=300" } });
}
