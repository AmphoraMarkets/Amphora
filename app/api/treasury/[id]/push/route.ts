import { NextResponse } from "next/server";
import { addSubscription, openTreasury } from "@/lib/treasury";

export const dynamic = "force-dynamic";

/** Add this device's push subscription to the treasury's policy-breach alerts. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await openTreasury((await params).id, req.headers.get("x-treasury-token"));
  if (!t) return NextResponse.json({ error: "Not found or wrong token." }, { status: 404 });
  try { await addSubscription(t, (await req.json()).subscription); return NextResponse.json({ ok: true }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message) }, { status: 400 }); }
}
