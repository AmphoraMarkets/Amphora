import { NextResponse } from "next/server";
import { pingHook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

/** Sends a signed `ping` event to the webhook now and reports the HTTP status your endpoint returned. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const status = await pingHook((await params).id, req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null);
  return status == null ? NextResponse.json({ error: "Not found or wrong token." }, { status: 404 }) : NextResponse.json({ delivered: status >= 200 && status < 300, status });
}
