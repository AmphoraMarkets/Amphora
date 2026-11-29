import { NextResponse } from "next/server";
import { after } from "next/server";
import { netSummary } from "@/lib/net";
import { accrued, readHistory, recordSnapshot } from "@/lib/portfolioHistory";

/** Read-only: what a wallet earns and pays in interest across HyperLend, HypurrFi, Felix and Morpho. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  try {
    const [s, hist] = await Promise.all([netSummary(user as `0x${string}`), readHistory(user)]);
    after(() => recordSnapshot(user, s).catch(() => {}));
    return NextResponse.json({ ...s, history: hist, accruedUsd: accrued(hist) }, { headers: { "cache-control": "private, max-age=30" } });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 502 });
  }
}
