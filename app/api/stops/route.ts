import { NextResponse } from "next/server";
import { registerStop } from "@/lib/stops";

export const dynamic = "force-dynamic";

/** Adds a Morpho loan to the stop-order watch list once its order is set on-chain (checked here). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string; market?: string } | null;
  if (!b?.user || !/^0x[0-9a-fA-F]{40}$/.test(b.user) || !b.market || !/^0x[0-9a-fA-F]{64}$/.test(b.market)) return NextResponse.json({ error: "Send user and market." }, { status: 400 });
  const r = await registerStop(b.user as `0x${string}`, b.market as `0x${string}`).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
