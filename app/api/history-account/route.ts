import { NextResponse } from "next/server";
import { hlSummary, lendingHistory } from "@/lib/historyData";
import { loadRisk } from "@/lib/riskdata";

/** Trading and lending history for a wallet (public data). */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const user = p.get("user") ?? "";
  const days = Math.min(90, Math.max(1, Number(p.get("days") ?? 30)));
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  const mids = Object.fromEntries((await loadRisk().catch(() => [])).map((r) => [r.coin, r.mid]));
  const [hl, lending] = await Promise.all([
    hlSummary(user as `0x${string}`, days).catch((e) => ({ error: String(e) })),
    lendingHistory(user as `0x${string}`, mids).catch(() => ({ enabled: false, events: [], interestEarnedUsd: 0, interestPaidUsd: 0 }))
  ]);
  return NextResponse.json({ days, hl, lending }, { headers: { "cache-control": "private, max-age=30" } });
}
