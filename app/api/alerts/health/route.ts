import { NextResponse } from "next/server";
import { runHealth } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Runs every 5 minutes from Vercel Schedules: liquidation (health factor) push alerts. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  return NextResponse.json({ ok: true, health: await runHealth().catch((e) => ({ error: String(e).slice(0, 200) })) });
}
