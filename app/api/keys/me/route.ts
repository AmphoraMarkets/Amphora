import { NextResponse } from "next/server";
import { keyFrom, keyId, keyInfo, revokeKey, usageOf } from "@/lib/apiKeys";

export const dynamic = "force-dynamic";

/** GET: the calling key's label and usage by day and endpoint (last 35 days). DELETE: revoke it. */
export async function GET(req: Request) {
  const id = keyId(keyFrom(req.headers));
  if (!id) return NextResponse.json({ error: "Send a valid key in x-api-key." }, { status: 401 });
  const [info, usage] = await Promise.all([keyInfo(id), usageOf(id)]);
  return NextResponse.json({ id, label: info?.label ?? null, created: info?.created ?? null, revoked: info?.revoked ?? null, usage });
}
export async function DELETE(req: Request) {
  const id = keyId(keyFrom(req.headers));
  if (!id) return NextResponse.json({ error: "Send a valid key in x-api-key." }, { status: 401 });
  return (await revokeKey(id)) ? new Response(null, { status: 204 }) : NextResponse.json({ error: "Unknown key" }, { status: 404 });
}
