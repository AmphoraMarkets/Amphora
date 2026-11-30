import { NextResponse } from "next/server";
import { readLog } from "@/lib/keeperLog";

export const dynamic = "force-dynamic";

/** Transactions Amphora's keepers sent on behalf of a wallet (newest first, last 200). */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "user must be an address" }, { status: 400 });
  return NextResponse.json({ user, actions: await readLog(user) }, { headers: { "cache-control": "no-store" } });
}
