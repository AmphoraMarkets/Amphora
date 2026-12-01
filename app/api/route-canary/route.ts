import { NextResponse } from "next/server";
import { runRouteCanary, saveCanary } from "@/lib/routeCanary";
import { beat } from "@/lib/status";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Hourly from Vercel Schedules: simulate the keepers' swap routes on live HyperEVM (nothing is sent). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const results = await runRouteCanary().catch((e) => [{ name: "route canary", ok: false, detail: String(e).slice(0, 120) }]);
  await saveCanary(results).catch(() => {});
  const bad = results.filter((r) => !r.ok);
  await beat("routes", !bad.length, bad.length ? `failing: ${bad.map((r) => r.name.split(" (")[0]).join(", ")}` : undefined);
  return NextResponse.json({ ok: !bad.length, results });
}
