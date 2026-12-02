import { NextResponse } from "next/server";
import { runAlerts, runLiquidity, runParamAlerts, runSystem } from "@/lib/alerts";
import { watchSystem } from "@/lib/systemRisk";
import { runRefinancer } from "@/lib/refinancer";
import { runAutoRefi } from "@/lib/autoRefi";
import { runAutoYield } from "@/lib/autoYield";
import { runYieldToHype } from "@/lib/yieldToHype";
import { runRateOrders } from "@/lib/rateOrders";
import { runCurator } from "@/lib/curator";
import { recordVaultSnapshot } from "@/lib/trackRecord";
import { tokenCa } from "@/lib/tokenCa";
import { del } from "@vercel/blob";
import { watchPending } from "@/lib/pending";
import { runTreasuries } from "@/lib/treasury";
import { runAutoRate } from "@/lib/felixRedemption";
import { watchParams } from "@/lib/paramWatch";
import { recordBadDebt } from "@/lib/badDebt";
import { recordGrades } from "@/lib/grades";
import { recordYieldIndex } from "@/lib/realYield";
import { emit } from "@/lib/webhooks";
import { loadLenderData } from "@/lib/rates";
import { recordRates } from "@/lib/rateHistory";
import { postRisk } from "@/lib/riskOracle";
import { loadRisk } from "@/lib/riskdata";
import { beat } from "@/lib/status";
import { pauseState } from "@/lib/killSwitch";
import { recordRuns } from "@/lib/keeperLog";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // keeper sends wait for HyperEVM big blocks (about one a minute)

/** Runs every 30 minutes from Vercel Schedules: rate alerts, withdrawal-risk alerts, rate history, and the on-chain risk oracle on Elysium. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  // Emergency stop: checks and alerts still run, keepers send nothing.
  const { paused } = await pauseState();
  const [alerts, , oracle, liquidity] = await Promise.all([
    runAlerts().catch((e) => ({ error: String(e) })),
    loadLenderData().then((rows) => recordRates(rows)).catch(() => {}),
    loadRisk(14).then((rows) => postRisk(rows)).catch((e) => ({ error: String(e).slice(0, 200) })),
    runLiquidity().catch((e) => ({ error: String(e).slice(0, 200) }))
  ]);
  // Lender and curator parameter changes: record them, then tell the wallets they touch.
  const params = await watchParams().then(async (ev) => {
    const hooks = await emit("param.change", ev.map((e) => ({ key: `${e.protocolId}:${e.subject}:${e.field}:${e.to}:${e.at}`, protocol: e.protocolId, data: e }))).catch(() => null);
    return { push: await runParamAlerts(ev), hooks };
  }).catch((e) => ({ error: String(e).slice(0, 200) }));
  const badDebt = await recordBadDebt().catch((e) => ({ error: String(e).slice(0, 200) }));
  const yieldIndex = await recordYieldIndex().catch((e) => ({ error: String(e).slice(0, 200) }));
  // System risk: grade drops and a nearer liquidation cascade, to push subscribers and webhooks.
  const system = await watchSystem().then(async (ev) => ({
    events: ev.length,
    push: await runSystem(ev.map((e) => ({ title: e.title, body: e.body, url: e.url }))),
    hooks: await emit("risk.system", ev.map((e) => ({ key: e.key, data: { kind: e.kind, subject: e.subject, from: e.from, to: e.to, title: e.title, detail: e.body } }))).catch(() => null)
  })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Auto-refinance: loans whose owners approved markets on AmphoraRefinancer, moved when one is cheaper enough.
  const refinance = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runRefinancer({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Cross-lender auto-refinance: HyperLend ↔ HypurrFi ↔ Morpho for opted-in loans.
  const crossRefi = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runAutoRefi({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Lenders: auto-yield between their own listed vaults, and auto-repay of their loan from vault yield.
  const autoYield = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runAutoYield({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Lenders: swap only the interest their stablecoin deposit earned to HYPE, on their schedule.
  const yieldToHype = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runYieldToHype({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Borrow limit orders: fill the ones whose rate is now at or under their cap.
  const rateOrders = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runRateOrders({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Amphora USDC vault: caps and allocation follow the published rules (no-op until the vault exists).
  const curator = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runCurator({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Pending vault changes (timelocked caps, new markets, removals, timelock or guardian): tell holders and webhooks once.
  const pending = await watchPending().then(async ({ items, events }) => ({
    open: items.length, fresh: events.length, push: await runParamAlerts(events),
    hooks: await emit("param.change", events.map((e) => ({ key: `pending:${e.subject}:${e.from}:${e.to}`, protocol: "morpho", data: e }))).catch(() => null)
  })).catch((e) => ({ error: String(e).slice(0, 200) }));
  // Treasury mode: policy checks for every treasury with alerts on.
  const treasuries = await runTreasuries().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Felix auto-rate: troves whose owners made Amphora their interest delegate.
  const autoRate = await (paused ? Promise.resolve({ skipped: "paused by the emergency stop" }) : runAutoRate({ send: true })).catch((e) => ({ error: String(e).slice(0, 200) }));
  const grades = await recordGrades().catch((e) => ({ error: String(e).slice(0, 200) }));
  // Track record: one share-price snapshot of the Amphora vault per UTC day.
  await recordVaultSnapshot().catch(() => null);
  await tokenCa().catch(() => null); // saves the $AMPHORA address the first run after launch
  // Points were dropped before launch: remove the wallet list and tallies collected while they briefly ran.
  await del(["points/candidates-v1.json", "points/s0-v1.json"]).catch(() => null);
  await recordRuns({ refinance, crossRefi, autoYield, yieldToHype, rateOrders, autoRate }).catch(() => {});
  await beat("rates", !(alerts && "error" in alerts));
  return NextResponse.json({ ok: true, alerts, oracle, liquidity, params, badDebt, grades, yieldIndex, system, refinance, crossRefi, autoYield, yieldToHype, rateOrders, curator, pending, treasuries, autoRate });
}
