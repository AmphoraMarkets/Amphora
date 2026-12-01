import { NextResponse, after } from "next/server";
import { recordHealth } from "@/lib/healthHistory";
import { felixTroves, lenderPositions } from "@/lib/onchain";
import { morphoPositions } from "@/lib/morphoApi";

/** Read-only: a wallet's lending positions across HyperLend and HypurrFi (public on-chain data). */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
  try {
    const [positions, felix, morpho] = await Promise.all([lenderPositions(user as `0x${string}`), felixTroves(user as `0x${string}`).catch(() => []), morphoPositions(user as `0x${string}`).catch(() => [])]);
    const hf: Record<string, number> = Object.fromEntries([
      ...positions.filter((p) => p.debtUsd > 1 && p.healthFactor != null).map((p) => [`aave:${p.id}`, p.healthFactor as number]),
      ...felix.filter((t) => t.debt > 0).map((t) => [`felix:${t.id}`, t.healthFactor]),
      ...morpho.filter((m) => m.debt > 0 && m.healthFactor != null).map((m) => [`morpho:${m.market.id}`, m.healthFactor as number])
    ]);
    after(() => recordHealth(user, hf).catch(() => {}));
    return NextResponse.json({ positions, felix, morpho, updatedAt: Date.now() }, { headers: { "cache-control": "private, max-age=10" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
