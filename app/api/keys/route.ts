import { NextResponse } from "next/server";
import { createKey } from "@/lib/apiKeys";

export const dynamic = "force-dynamic";

/** Create a free API key: POST {"label":"my app"}. The key is shown once; send it as x-api-key. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { label?: string };
  try {
    const k = await createKey(String(b.label ?? "My app"));
    return NextResponse.json({ id: k.id, key: k.key, limits: "5x the anonymous per-minute limit on every endpoint", header: "x-api-key" }, { status: 201 });
  } catch (e) { return NextResponse.json({ error: String((e as Error).message) }, { status: 400 }); }
}
