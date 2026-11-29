import { NextResponse } from "next/server";
import { outboxProof } from "@/lib/elysiumWithdrawals";

/** Outbox proof for a confirmed Elysium withdrawal. */
export async function GET(req: Request) {
  const pos = new URL(req.url).searchParams.get("position") ?? "";
  if (!/^\d{1,20}$/.test(pos)) return NextResponse.json({ error: "Bad position" }, { status: 400 });
  try {
    return NextResponse.json({ proof: await outboxProof(BigInt(pos)) });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 409 });
  }
}
