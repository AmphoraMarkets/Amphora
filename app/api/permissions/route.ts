import { NextResponse } from "next/server";
import { permissionsOf } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Standing permissions a wallet gave to Amphora's contracts and the swap router, with the calls that revoke them. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "user must be an address" }, { status: 400 });
  try { return NextResponse.json({ user, grants: await permissionsOf(user as `0x${string}`) }, { headers: { "cache-control": "no-store" } }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message ?? e).slice(0, 160) }, { status: 502 }); }
}
