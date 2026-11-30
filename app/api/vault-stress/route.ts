import { NextResponse } from "next/server";
import { vaultStress } from "@/lib/vaultStress";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Stress test for one Morpho vault (?vault=0x…): losses if HYPE, BTC or ETH fell 20/40/60%. */
export async function GET(req: Request) {
  const v = new URL(req.url).searchParams.get("vault") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return NextResponse.json({ error: "Send ?vault=0x…" }, { status: 400 });
  const r = await vaultStress(v);
  return r ? NextResponse.json(r, { headers: { "cache-control": "public, s-maxage=900, stale-while-revalidate=1800" } }) : NextResponse.json({ error: "Unknown vault" }, { status: 404 });
}
