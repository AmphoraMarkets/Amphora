import { NextResponse } from "next/server";
import type { Address } from "viem";
import { yearReport } from "@/lib/report";

export const maxDuration = 60;

/** Yearly report for a wallet: `/api/report?wallet=0x…&year=2026`. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const wallet = q.get("wallet") ?? "";
  const year = Number(q.get("year") ?? new Date().getUTCFullYear());
  const now = new Date().getUTCFullYear();
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet) || !Number.isInteger(year) || year < 2024 || year > now) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const mids = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" })
    .then((r) => r.json() as Promise<Record<string, string>>).then((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v)]))).catch(() => ({}));
  const r = await yearReport(wallet as Address, year, mids);
  // Past years do not change: cache them for a day; the current year for 10 minutes.
  return NextResponse.json(r, { headers: { "cache-control": `private, max-age=${year < now ? 86400 : 600}` } });
}
