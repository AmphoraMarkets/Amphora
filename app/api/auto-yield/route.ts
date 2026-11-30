import { NextResponse } from "next/server";
import { registerYield } from "@/lib/autoYield";

export const dynamic = "force-dynamic";

/** Adds a lender to the auto-yield / auto-repay keeper list (the contract itself only acts on their on-chain settings). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { user?: string; asset?: string; minGapPts?: number; repay?: boolean } | null;
  const ok = (a?: string) => !!a && /^0x[0-9a-fA-F]{40}$/.test(a);
  if (!b || !ok(b.user) || !ok(b.asset)) return NextResponse.json({ error: "Send user and asset." }, { status: 400 });
  const gap = Math.min(10, Math.max(0.1, Number(b.minGapPts ?? 0.5)));
  const r = await registerYield({ user: b.user as `0x${string}`, asset: b.asset as `0x${string}`, minGapPts: gap, repay: !!b.repay }).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
