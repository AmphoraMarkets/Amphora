import { NextResponse } from "next/server";
import { automationsOf } from "@/lib/automations";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Every automation a wallet has on (guards, stops, auto-refinance, auto-yield, rate orders), with the call to turn each off. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "user must be an address" }, { status: 400 });
  try { return NextResponse.json({ user, automations: await automationsOf(user as `0x${string}`) }, { headers: { "cache-control": "no-store" } }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message ?? e).slice(0, 160) }, { status: 502 }); }
}
