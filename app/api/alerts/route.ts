import { NextResponse } from "next/server";
import { rulesFor, saveAlerts, type PushSub, type Rule } from "@/lib/alerts";

/** Save (or clear with an empty list) the rate-alert rules for one push subscription. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { subscription?: PushSub; rules?: Rule[] } | null;
  if (!b?.subscription || !Array.isArray(b.rules)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    return NextResponse.json({ rules: await saveAlerts(b.subscription, b.rules) });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 400 });
  }
}

export async function GET(req: Request) {
  const endpoint = new URL(req.url).searchParams.get("endpoint") ?? "";
  if (!endpoint.startsWith("https://")) return NextResponse.json({ rules: [] });
  return NextResponse.json({ rules: await rulesFor(endpoint) }, { headers: { "cache-control": "no-store" } });
}
