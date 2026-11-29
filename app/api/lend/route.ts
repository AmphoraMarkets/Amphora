import { NextResponse } from "next/server";
import { LEND_ASSETS, lendOffers, type LendAsset } from "@/lib/lend";

export const revalidate = 300;

export async function GET(req: Request) {
  const asset = (new URL(req.url).searchParams.get("asset") ?? "USDC") as LendAsset;
  if (!(asset in LEND_ASSETS)) return NextResponse.json({ error: "Unsupported asset" }, { status: 400 });
  try {
    return NextResponse.json({ asset, offers: await lendOffers(asset) }, { headers: { "cache-control": "public, s-maxage=300" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
