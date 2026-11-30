import { NextResponse } from "next/server";
import { authHook, deleteHook, publicHook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";
const bearer = (req: Request) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;

/** GET: a webhook's settings and delivery stats. DELETE: remove it. Both need `Authorization: Bearer <token>`. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const x = await authHook((await params).id, bearer(req));
  return x ? NextResponse.json(publicHook(x.h)) : NextResponse.json({ error: "Not found or wrong token." }, { status: 404 });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return (await deleteHook((await params).id, bearer(req))) ? new Response(null, { status: 204 }) : NextResponse.json({ error: "Not found or wrong token." }, { status: 404 });
}
