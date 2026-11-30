import { NextResponse } from "next/server";
import { lastBeats } from "@/lib/status";

export const dynamic = "force-dynamic";

/** When each scheduled job last finished. Public and cheap: the backup scheduler (GitHub Actions) polls it. */
export async function GET() {
  const beats = await lastBeats();
  const now = Date.now();
  return NextResponse.json({ now, beats, ageMin: Object.fromEntries(Object.entries(beats).map(([k, v]) => [k, v ? Math.round((now - v) / 60_000) : null])) }, { headers: { "cache-control": "no-store" } });
}
