import { NextResponse } from "next/server";
import { keeperAddress, registerAuto } from "@/lib/felixRedemption";
import type { FelixBranch } from "@/lib/felix";

export const dynamic = "force-dynamic";

/** GET: the keeper address to set as interest delegate. POST {branch, id, targetShare}: start auto-rate (checked on-chain). */
export async function GET() { return NextResponse.json({ delegate: keeperAddress() }); }
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { branch?: string; id?: string; targetShare?: number } | null;
  if (!b || !["HYPE", "BTC", "kHYPE"].includes(String(b.branch)) || !/^\d{1,80}$/.test(String(b.id))) return NextResponse.json({ error: "Send branch, id and targetShare." }, { status: 400 });
  const r = await registerAuto({ branch: b.branch as FelixBranch, id: String(b.id), targetShare: Number(b.targetShare) || 0.15 }).catch((e) => ({ error: String(e).slice(0, 120) }));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
