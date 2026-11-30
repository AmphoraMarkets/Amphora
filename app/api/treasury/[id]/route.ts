import { NextResponse } from "next/server";
import { deleteTreasury, openTreasury, report, updateTreasury } from "@/lib/treasury";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const tok = (req: Request) => req.headers.get("x-treasury-token");
const view = (t: Awaited<ReturnType<typeof openTreasury>>) => t && ({ id: t.id, name: t.name, wallets: t.wallets, policy: t.policy, created: t.created, devices: t.subs.length });

/** GET: the treasury with its live report and policy breaches. PUT: change name, wallets or policy. DELETE: remove. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await openTreasury((await params).id, tok(req));
  if (!t) return NextResponse.json({ error: "Not found or wrong token." }, { status: 404 });
  return NextResponse.json({ treasury: view(t), report: await report(t) });
}
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await openTreasury((await params).id, tok(req));
  if (!t) return NextResponse.json({ error: "Not found or wrong token." }, { status: 404 });
  try { return NextResponse.json({ treasury: view(await updateTreasury(t, (await req.json().catch(() => ({}))) as Record<string, unknown>)) }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message) }, { status: 400 }); }
}
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await openTreasury((await params).id, tok(req));
  if (!t) return NextResponse.json({ error: "Not found or wrong token." }, { status: 404 });
  await deleteTreasury(t);
  return new Response(null, { status: 204 });
}
