import { NextResponse } from "next/server";
import { registerY2H } from "@/lib/yieldToHype";

export const dynamic = "force-dynamic";

/** Adds a lender to the interest-to-HYPE keeper list (the contract itself only acts on their on-chain plan). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string } | null;
  if (!b?.user || !/^0x[0-9a-fA-F]{40}$/.test(b.user)) return NextResponse.json({ error: "Send user." }, { status: 400 });
  const r = await registerY2H(b.user as `0x${string}`).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
