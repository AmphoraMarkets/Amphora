import { NextResponse } from "next/server";
import { l2Books } from "@/lib/hl";

export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  if (!/^[A-Za-z0-9@/_-]{1,24}$/.test(coin)) return NextResponse.json({ error: "Bad coin" }, { status: 400 });
  try {
    const books = await l2Books(coin);
    return NextResponse.json(books, { headers: { "cache-control": "public, s-maxage=3" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
