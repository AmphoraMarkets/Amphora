import { NextResponse } from "next/server";
import { pauseState, setPause } from "@/lib/killSwitch";

export const dynamic = "force-dynamic";

const ok = (req: Request) => {
  const s = process.env.ADMIN_SECRET || process.env.CRON_SECRET;
  return !!s && req.headers.get("authorization") === `Bearer ${s}`;
};

/** GET: is the keeper emergency stop on? POST {"paused": true, "reason": "…"}: flip it. Needs ADMIN_SECRET (or CRON_SECRET). */
export async function GET(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  return NextResponse.json(await pauseState());
}
export async function POST(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  const b = (await req.json().catch(() => null)) as { paused?: boolean; reason?: string } | null;
  if (typeof b?.paused !== "boolean") return NextResponse.json({ error: 'Send {"paused": true|false, "reason": "…"}' }, { status: 400 });
  await setPause({ paused: b.paused, reason: (b.reason ?? "").slice(0, 200) });
  return NextResponse.json(await pauseState());
}
