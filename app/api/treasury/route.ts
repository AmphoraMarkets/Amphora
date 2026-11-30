import { NextResponse } from "next/server";
import { createTreasury } from "@/lib/treasury";

export const dynamic = "force-dynamic";

/** Create a treasury: POST {name, wallets[], policy?}. Returns its id and access token (shown once). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try { return NextResponse.json(await createTreasury(b ?? {}), { status: 201 }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message) }, { status: 400 }); }
}
