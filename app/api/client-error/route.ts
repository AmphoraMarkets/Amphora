import { NextResponse, after } from "next/server";
import { clean, recordClientError } from "@/lib/clientErrors";

/** Browser error reports from components/ErrorReporter (rate limited per IP by middleware). */
export async function POST(req: Request) {
  const text = await req.text().catch(() => "");
  if (!text || text.length > 4000) return NextResponse.json({ ok: false }, { status: 400 });
  let b: { msg?: unknown; path?: unknown; src?: unknown; mobile?: unknown } = {};
  try { b = JSON.parse(text); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const msg = clean(String(b.msg ?? ""));
  const path = String(b.path ?? "/").split("?")[0].replace(/0x[0-9a-fA-F]{40,}/g, ":address").slice(0, 120);
  if (!msg || !path.startsWith("/")) return NextResponse.json({ ok: false }, { status: 400 });
  const src = typeof b.src === "string" ? clean(b.src.replace(/^https?:\/\/[^/]+/, ""), 160) : undefined;
  after(() => recordClientError({ msg, path, src, device: b.mobile === true ? "mobile" : "desktop" }).catch(() => {}));
  return NextResponse.json({ ok: true });
}
