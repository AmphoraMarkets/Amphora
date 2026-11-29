import { NextResponse } from "next/server";
import { runDigest } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Runs every Monday from Vercel Schedules: Monday digest push. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  return NextResponse.json({ ok: true, digest: await runDigest().catch((e) => ({ error: String(e).slice(0, 200) })) });
}
