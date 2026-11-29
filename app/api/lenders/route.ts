import { NextResponse } from "next/server";
import { felixTroves, lenderPositions } from "@/lib/onchain";
import { morphoPositions } from "@/lib/morphoApi";

/** Read-only: a wallet's lending positions across HyperLend and HypurrFi (public on-chain data). */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  try {
    const [positions, felix, morpho] = await Promise.all([lenderPositions(user as `0x${string}`), felixTroves(user as `0x${string}`).catch(() => []), morphoPositions(user as `0x${string}`).catch(() => [])]);
    return NextResponse.json({ positions, felix, morpho, updatedAt: Date.now() }, { headers: { "cache-control": "private, max-age=10" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
