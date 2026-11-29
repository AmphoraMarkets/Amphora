import { NextResponse } from "next/server";
import { withdrawalsFor } from "@/lib/elysiumWithdrawals";

/** Native HYPE withdrawals from Elysium for a wallet, with claim status (public on-chain data). */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  try {
    return NextResponse.json(await withdrawalsFor(user as `0x${string}`), { headers: { "cache-control": "private, max-age=20" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
