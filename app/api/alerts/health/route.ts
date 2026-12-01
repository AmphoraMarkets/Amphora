import { NextResponse } from "next/server";
import { loansOf, runHealth, runParamAlerts, runPrice, runStatus } from "@/lib/alerts";
import { emit, emitHealth } from "@/lib/webhooks";
import { radar } from "@/lib/radar";
import { detectIncidents } from "@/lib/incidents";
import { monitorOracles } from "@/lib/oracles";
import { beat } from "@/lib/status";
import { pauseState } from "@/lib/killSwitch";
import { recordRuns } from "@/lib/keeperLog";
import { indexStep } from "@/lib/borrowerIndex";
import { runKeeper } from "@/lib/keeper";
import { runProtector } from "@/lib/protector";
import { runLiquidator } from "@/lib/liquidator";
import { runStops } from "@/lib/stops";
import { runAaveGuard } from "@/lib/aaveGuard";
import { runFelixGuard } from "@/lib/felixGuard";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // keeper sends wait for HyperEVM big blocks (about one a minute)

/** Runs every 5 minutes from Vercel Schedules: liquidation push alerts, price alerts, the radar index, the soft-liquidation keeper and self-monitoring. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  // Emergency stop: checks and alerts still run, keepers send nothing.
  const { paused } = await pauseState();
  const health = await runHealth().catch((e) => ({ error: String(e).slice(0, 200) }));
  const price = await runPrice().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Borrower index for the liquidation radar: new blocks forward, older history backward, every run.
  const index = await indexStep().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Soft liquidations users opted into (Morpho pre-liquidation), run by Amphora's keeper when it is configured.
  const keeper = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runKeeper({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Auto-protect: loans whose owners set a trigger LTV on AmphoraProtector, brought back to their own target.
  const protect = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runProtector({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Morpho liquidations of loans past their LLTV, run by Amphora's liquidator (bonus to the treasury).
  const liquidations = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runLiquidator({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Stop-loss / take-profit orders on Morpho positions.
  const stops = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runStops({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // HyperLend / HypurrFi guards: auto-protect and stop / take-profit.
  const aaveGuard = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runAaveGuard({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  const felixGuard = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runFelixGuard({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Oracle monitor: new incidents go to wallets holding that asset on that lender (same path as parameter changes).
  const oracles = await monitorOracles().then(async ({ rows, events }) => ({
    watched: rows.length, off: rows.filter((r) => r.status === "bad").length, pushed: await runParamAlerts(events),
    hooks: await emit("oracle.alert", events.map((e) => ({ key: `${e.protocolId}:${e.subject}:${e.to}:${e.at}`, protocol: e.protocolId, data: e }))).catch(() => null)
  })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Developer webhooks: wallet health and fresh liquidations.
  const hooks = {
    health: await emitHealth(loansOf).catch((e) => ({ error: String(e).slice(0, 200) })),
    liquidations: await radar().then((r) => emit("liquidation", r.liquidations.filter((l) => Date.now() - l.time < 3 * 3600_000).map((l) => ({ key: l.tx, protocol: l.protocol, usd: l.repaidUsd, data: l })))).catch((e) => ({ error: String(e).slice(0, 200) }))
  };
  // Incident pages: large liquidations, oracles far off, bad debt jumps (webhook risk.system on new or updated ones).
  const incidents = await detectIncidents().then(async (xs) => ({ touched: xs.length, hooks: await emit("risk.system", xs.map((i) => ({ key: `incident:${i.id}:${i.events}`, data: { kind: "incident", id: i.id, title: i.title, status: i.status, url: `/incidents/${i.id}` } }))).catch(() => null) })).catch((e) => ({ error: String(e).slice(0, 200) }));
  await recordRuns({ softLiq: keeper, protect, stops, aaveGuard, felixGuard }).catch(() => {});
  await beat("health", !("error" in health) && !("error" in index));
  // Self-monitoring last, so this run's own heartbeat counts.
  const status = await runStatus().catch((e) => ({ error: String(e).slice(0, 200) }));
  return NextResponse.json({ ok: true, health, price, index, keeper, protect, liquidations, stops, aaveGuard, felixGuard, oracles, hooks, incidents, status });
}
