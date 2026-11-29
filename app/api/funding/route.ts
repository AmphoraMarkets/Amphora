import { NextResponse } from "next/server";
import { fundingHistory, perpMarkets } from "@/lib/hl";

export const revalidate = 60;

export async function GET(req: Request) {
  const coin = new URL(req.url).searchParams.get("coin") ?? "HYPE";
  if (!/^[A-Za-z0-9]{1,16}$/.test(coin)) return NextResponse.json({ error: "Bad coin" }, { status: 400 });
  try {
    const [markets, hist] = await Promise.all([perpMarkets(), fundingHistory(coin, Date.now() - 7 * 864e5)]);
    const m = markets.find((x) => x.name === coin);
    const nowApr = m ? Number(m.ctx.funding) * 24 * 365 : null;
    const avg7Apr = hist.length ? (hist.reduce((s, h) => s + Number(h.fundingRate), 0) / hist.length) * 24 * 365 : null;
    const positiveShare = hist.length ? hist.filter((h) => Number(h.fundingRate) > 0).length / hist.length : null;
    return NextResponse.json({ coin, nowApr, avg7Apr, positiveShare, markPx: m ? Number(m.ctx.markPx) : null, points: hist.slice(-168).map((h) => [h.time, Number(h.fundingRate)]) });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
