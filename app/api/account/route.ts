import { NextResponse } from "next/server";
import { clearinghouseState } from "@/lib/hl";

/** Read-only Hyperliquid account summary for a wallet address (public data). */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  try {
    const s = await clearinghouseState(user);
    return NextResponse.json(s, { headers: { "cache-control": "private, max-age=5" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
