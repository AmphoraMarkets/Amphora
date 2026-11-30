import { NextResponse } from "next/server";
import { registerRefinancer } from "@/lib/refinancer";

export const dynamic = "force-dynamic";

/** Adds a wallet to the auto-refinance watch list once its rule is set on-chain (checked here). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string } | null;
  if (!b?.user || !/^0x[0-9a-fA-F]{40}$/.test(b.user)) return NextResponse.json({ error: "Send user." }, { status: 400 });
  const r = await registerRefinancer(b.user as `0x${string}`).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
