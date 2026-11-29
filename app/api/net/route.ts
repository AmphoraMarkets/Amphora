import { NextResponse } from "next/server";
import { netSummary } from "@/lib/net";

/** Read-only: what a wallet earns and pays in interest across HyperLend, HypurrFi, Felix and Morpho. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  try {
    return NextResponse.json(await netSummary(user as `0x${string}`), { headers: { "cache-control": "private, max-age=30" } });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 502 });
  }
}
