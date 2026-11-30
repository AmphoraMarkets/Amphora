import { NextResponse } from "next/server";
import { registerGuard } from "@/lib/aaveGuard";

export const dynamic = "force-dynamic";

/** Adds a HyperLend/HypurrFi loan to the guard watch list once its guard is set on-chain (checked here). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string; lender?: string; coll?: string; debt?: string } | null;
  const ok = (a?: string) => !!a && /^0x[0-9a-fA-F]{40}$/.test(a);
  if (!b || !ok(b.user) || !ok(b.coll) || !ok(b.debt) || (b.lender !== "hyperlend" && b.lender !== "hypurrfi")) return NextResponse.json({ error: "Send user, lender, coll and debt." }, { status: 400 });
  const r = await registerGuard({ user: b.user as `0x${string}`, lender: b.lender, coll: b.coll as `0x${string}`, debt: b.debt as `0x${string}` }).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
