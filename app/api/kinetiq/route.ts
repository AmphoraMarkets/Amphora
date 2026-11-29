import { NextResponse } from "next/server";
import { kinetiqStats } from "@/lib/rates";

export const revalidate = 300;

export async function GET() {
  const k = await kinetiqStats().catch(() => null);
  return NextResponse.json({ apy: k?.apy ?? null, tvlUsd: k?.tvlUsd ?? null }, { headers: { "cache-control": "public, s-maxage=300" } });
}
