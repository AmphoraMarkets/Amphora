import { NextResponse } from "next/server";
import { registerRefi } from "@/lib/autoRefi";

export const dynamic = "force-dynamic";

/** Adds a loan to the cross-lender auto-refinance list once the borrower turned it on on-chain (checked here). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string; coll?: string; debt?: string } | null;
  const ok = (a?: string) => !!a && /^0x[0-9a-fA-F]{40}$/.test(a);
  if (!b || !ok(b.user) || !ok(b.coll) || !ok(b.debt)) return NextResponse.json({ error: "Send user, coll and debt." }, { status: 400 });
  const r = await registerRefi({ user: b.user as `0x${string}`, coll: b.coll as `0x${string}`, debt: b.debt as `0x${string}` }).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
