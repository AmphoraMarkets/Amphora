import { NextResponse } from "next/server";
import { runHealth, runPrice, runStatus } from "@/lib/alerts";
import { beat } from "@/lib/status";
import { indexStep } from "@/lib/borrowerIndex";
import { runKeeper } from "@/lib/keeper";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Runs every 5 minutes from Vercel Schedules: liquidation push alerts, price alerts, the radar index, the soft-liquidation keeper and self-monitoring. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const health = await runHealth().catch((e) => ({ error: String(e).slice(0, 200) }));
  const price = await runPrice().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Borrower index for the liquidation radar: new blocks forward, older history backward, every run.
  const index = await indexStep().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Soft liquidations users opted into (Morpho pre-liquidation), run by Amphora's keeper when it is configured.
  const keeper = await runKeeper({ send: true }).catch((e) => ({ error: String(e).slice(0, 200) }));
  await beat("health", !("error" in health) && !("error" in index));
  // Self-monitoring last, so this run's own heartbeat counts.
  const status = await runStatus().catch((e) => ({ error: String(e).slice(0, 200) }));
  return NextResponse.json({ ok: true, health, price, index, keeper, status });
}
