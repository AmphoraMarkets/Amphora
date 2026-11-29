import { NextResponse } from "next/server";
import { readHistory } from "@/lib/history";

export async function GET(req: Request) {
  const coin = new URL(req.url).searchParams.get("coin") ?? "";
  if (!/^[A-Za-z0-9]{1,16}$/.test(coin)) return NextResponse.json({ error: "Bad coin" }, { status: 400 });
  const hist = await readHistory();
  const since = Date.now() - 24 * 3600_000;
  const points = (hist[coin] ?? []).filter((p) => p[0] >= since);
  return NextResponse.json({ coin, points }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } });
}
