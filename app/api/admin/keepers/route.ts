import { NextResponse } from "next/server";
import { pauseState, setPause } from "@/lib/killSwitch";
import { acceptRoles } from "@/lib/contractWatch";

export const dynamic = "force-dynamic";

const ok = (req: Request) => {
  const s = process.env.ADMIN_SECRET || process.env.CRON_SECRET;
  return !!s && req.headers.get("authorization") === `Bearer ${s}`;
};

/**
 * GET: emergency stop and launch limit. POST {"paused": true, "reason": "…"} flips the stop; {"maxUsd": 25000} sets the
 * guarded-launch limit (null removes it). Both can be sent together. Needs ADMIN_SECRET (or CRON_SECRET).
 */
export async function GET(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  return NextResponse.json(await pauseState());
}
export async function POST(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  const b = (await req.json().catch(() => null)) as { paused?: boolean; reason?: string; maxUsd?: number | null; acceptRoles?: boolean } | null;
  // After an intended owner / keeper change: make the current on-chain roles the new baseline for the watcher.
  if (b?.acceptRoles === true) return NextResponse.json({ accepted: await acceptRoles() });
  const okMax = b && (b.maxUsd === undefined || b.maxUsd === null || (typeof b.maxUsd === "number" && b.maxUsd > 0));
  if (!b || (typeof b.paused !== "boolean" && b.maxUsd === undefined) || !okMax) return NextResponse.json({ error: 'Send {"paused": true|false, "reason": "…"} and/or {"maxUsd": 25000 | null}' }, { status: 400 });
  const cur = await pauseState();
  await setPause({ paused: typeof b.paused === "boolean" ? b.paused : cur.paused, reason: (b.reason ?? cur.reason ?? "").slice(0, 200), maxUsd: b.maxUsd === undefined ? cur.maxUsd : b.maxUsd });
  return NextResponse.json(await pauseState());
}
