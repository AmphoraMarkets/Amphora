import { NextResponse } from "next/server";
import { runDigest } from "@/lib/alerts";
import { beat } from "@/lib/status";
import { freezeWeek } from "@/lib/weekly";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Runs every Monday from Vercel Schedules: Monday digest push. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const digest = await runDigest().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Freeze this week's "State of HyperEVM Credit" issue.
  const state = await freezeWeek().catch((e) => ({ error: String(e).slice(0, 200) }));
  await beat("digest", !("error" in digest));
  return NextResponse.json({ ok: true, digest, state });
}
