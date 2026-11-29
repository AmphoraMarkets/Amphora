import { NextResponse } from "next/server";
import { runHealth, runPrice, runStatus } from "@/lib/alerts";
import { beat } from "@/lib/status";
import { indexStep } from "@/lib/borrowerIndex";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Runs every 5 minutes from Vercel Schedules: liquidation (health factor) push alerts. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const health = await runHealth().catch((e) => ({ error: String(e).slice(0, 200) }));
  const price = await runPrice().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Borrower index for the liquidation radar: new blocks forward, older history backward, every run.
  const index = await indexStep().catch((e) => ({ error: String(e).slice(0, 200) }));
  await beat("health", !("error" in health) && !("error" in index));
  // Self-monitoring last, so this run's own heartbeat counts.
  const status = await runStatus().catch((e) => ({ error: String(e).slice(0, 200) }));
  return NextResponse.json({ ok: true, health, price, index, status });
}
