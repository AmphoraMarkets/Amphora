import { NextResponse } from "next/server";
import { registerFelixGuard } from "@/lib/felixGuard";

export const dynamic = "force-dynamic";

/** Adds a Felix trove to the guard watch list once its guard is set on-chain (checked here). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { owner?: string; branch?: string; troveId?: string } | null;
  if (!b || !/^0x[0-9a-fA-F]{40}$/.test(b.owner ?? "") || !/^\d{1,80}$/.test(b.troveId ?? "") || (b.branch !== "HYPE" && b.branch !== "kHYPE")) return NextResponse.json({ error: "Send owner, branch (HYPE or kHYPE) and troveId." }, { status: 400 });
  const r = await registerFelixGuard({ owner: b.owner as `0x${string}`, branch: b.branch, troveId: b.troveId! }).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
