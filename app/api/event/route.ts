import { NextResponse, after } from "next/server";
import { FEATURES, recordEvent, recordOpen, type Feature } from "@/lib/stats";
import { addCandidate } from "@/lib/points";

/** Anonymous usage event from the app (wallet connect or a confirmed transaction). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { type?: string; address?: string; feature?: string; usd?: number } | null;
  if (b?.type === "open") {
    const tool = String(b.feature ?? "");
    if (!/^[a-z0-9-]{2,40}$/.test(tool)) return NextResponse.json({ ok: false }, { status: 400 });
    after(() => recordOpen(tool).catch(() => {}));
    return NextResponse.json({ ok: true });
  }
  if (!b || (b.type !== "connect" && b.type !== "tx") || !/^0x[0-9a-fA-F]{40}$/.test(b.address ?? "")) return NextResponse.json({ ok: false }, { status: 400 });
  const feature = (FEATURES as readonly string[]).includes(b.feature ?? "") ? (b.feature as Feature) : "other";
  const usd = typeof b.usd === "number" && Number.isFinite(b.usd) ? b.usd : undefined;
  after(() => recordEvent({ type: b.type as "connect" | "tx", address: b.address!, feature, usd }).catch(() => {}));
  if (b.type === "connect") after(() => addCandidate(b.address!).catch(() => {}));
  return NextResponse.json({ ok: true });
}
