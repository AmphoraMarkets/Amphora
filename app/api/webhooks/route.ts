import { NextResponse } from "next/server";
import { EVENTS, createHook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

/** GET: the events you can subscribe to. POST: register a webhook (returns its token and signing secret once). */
export async function GET() {
  return NextResponse.json({ events: EVENTS });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.url !== "string" || !Array.isArray(body.events)) return NextResponse.json({ error: "Send JSON with url and events." }, { status: 400 });
  const r = await createHook({ url: body.url, events: body.events.map(String), wallet: typeof body.wallet === "string" ? body.wallet : undefined, hf: body.hf as number | undefined, minUsd: body.minUsd as number | undefined, protocols: body.protocols as string[] | undefined });
  if ("error" in r) return NextResponse.json(r, { status: 400 });
  return NextResponse.json(r, { status: 201 });
}
