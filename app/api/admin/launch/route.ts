import { NextResponse } from "next/server";
import { readStats, alertSubscribers } from "@/lib/stats";
import { readKeeperDaily, KEEPER_JOBS } from "@/lib/keeperLog";
import { topClientErrors } from "@/lib/clientErrors";

export const dynamic = "force-dynamic";
const ok = (req: Request) => {
  const s = process.env.ADMIN_SECRET || process.env.CRON_SECRET;
  return !!s && req.headers.get("authorization") === `Bearer ${s}`;
};

/** Launch-week numbers for /admin: daily wallets and transactions by feature, tools opened, keeper actions, top errors. */
export async function GET(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  const days = Math.min(30, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 14));
  const [stats, keepers, errors, subs] = await Promise.all([readStats(days), readKeeperDaily(), topClientErrors(7, 10).catch(() => ({ total: 0, rows: [] })), alertSubscribers()]);
  return NextResponse.json({ stats, keepers, jobs: Object.fromEntries(KEEPER_JOBS.map((j) => [j.id, j.name])), errors, alertSubscribers: subs });
}
