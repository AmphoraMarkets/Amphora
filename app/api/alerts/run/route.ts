import { NextResponse } from "next/server";
import { runAlerts } from "@/lib/alerts";
import { loadLenderData } from "@/lib/rates";
import { recordRates } from "@/lib/rateHistory";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Runs every 30 minutes from Vercel Schedules: send due rate alerts and keep rate history recording. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const [alerts] = await Promise.all([
    runAlerts().catch((e) => ({ error: String(e) })),
    loadLenderData().then((rows) => recordRates(rows)).catch(() => {})
  ]);
  return NextResponse.json({ ok: true, alerts });
}
