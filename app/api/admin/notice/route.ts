import { NextResponse } from "next/server";
import { clearNotice, currentNotice, setNotice } from "@/lib/notice";

export const dynamic = "force-dynamic";
const ok = (req: Request) => {
  const s = process.env.ADMIN_SECRET || process.env.CRON_SECRET;
  return !!s && req.headers.get("authorization") === `Bearer ${s}`;
};

/**
 * Site announcement. POST {"text": "Scheduled maintenance 14:00–14:30 UTC", "level": "info"|"warn"|"down",
 * "link": "/status", "hours": 6} sets it (hours optional: it expires by itself); DELETE clears it. Needs ADMIN_SECRET.
 */
export async function GET(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  return NextResponse.json({ notice: await currentNotice() });
}
export async function POST(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  const b = (await req.json().catch(() => null)) as { text?: string; level?: string; link?: string; hours?: number } | null;
  const text = b?.text?.trim() ?? "";
  const level = b?.level ?? "info";
  if (!text || text.length > 240 || !["info", "warn", "down"].includes(level) || (b?.link && !/^(\/|https:\/\/)/.test(b.link)) || (b?.hours !== undefined && !(b.hours > 0 && b.hours <= 24 * 14)))
    return NextResponse.json({ error: 'Send {"text": "…" (max 240 chars), "level": "info"|"warn"|"down", "link"?: "/status", "hours"?: 1–336}' }, { status: 400 });
  return NextResponse.json({ notice: await setNotice({ text, level: level as "info" | "warn" | "down", link: b?.link, until: b?.hours ? Date.now() + b.hours * 3600_000 : undefined }) });
}
export async function DELETE(req: Request) {
  if (!ok(req)) return new Response("Unauthorized", { status: 401 });
  await clearNotice();
  return NextResponse.json({ notice: null });
}
