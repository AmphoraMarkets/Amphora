import { NextResponse } from "next/server";
import { registerProtected } from "@/lib/protector";

export const dynamic = "force-dynamic";

/** Adds a Morpho loan to the auto-protect watch list once its protection is set on-chain (checked here). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string; market?: string } | null;
  if (!b?.user || !/^0x[0-9a-fA-F]{40}$/.test(b.user) || !b.market || !/^0x[0-9a-fA-F]{64}$/.test(b.market)) return NextResponse.json({ error: "Send user and market." }, { status: 400 });
  const r = await registerProtected(b.user as `0x${string}`, b.market as `0x${string}`).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
