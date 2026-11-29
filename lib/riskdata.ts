import { l2Books, perpMarkets } from "./hl";
import { depthFromBook, LIQ_BUFFER, safeLtv, tier, type RiskRow } from "./risk";

export async function loadRisk(limit = 14): Promise<RiskRow[]> {
  const markets = await perpMarkets();
  const top = markets
    .sort((a, b) => Number(b.ctx.dayNtlVlm) - Number(a.ctx.dayNtlVlm))
    .slice(0, limit);
  if (!top.find((m) => m.name === "HYPE")) {
    const hype = markets.find((m) => m.name === "HYPE");
    if (hype) top.unshift(hype);
  }
  const rows = await Promise.all(
    top.map(async (m) => {
      try {
        const book = await l2Books(m.name);
        const d = depthFromBook(book);
        const d2 = d.depth.find((x) => x.band === 0.02)?.bidUsd ?? 0;
        const ltv = safeLtv(d2);
        const prev = Number(m.ctx.prevDayPx);
        const mark = Number(m.ctx.markPx);
        return {
          coin: m.name,
          mid: d.mid || mark,
          spreadBps: d.spreadBps,
          depth: d.depth,
          safeLtv: ltv,
          liqThreshold: ltv ? Math.min(0.9, ltv + LIQ_BUFFER) : 0,
          tier: tier(ltv),
          fundingApr: Number(m.ctx.funding) * 24 * 365,
          dayVolumeUsd: Number(m.ctx.dayNtlVlm),
          change24h: prev ? (mark - prev) / prev : 0
        } satisfies RiskRow;
      } catch {
        return null;
      }
    })
  );
  return rows.filter((r): r is RiskRow => r !== null).sort((a, b) => b.safeLtv - a.safeLtv || b.dayVolumeUsd - a.dayVolumeUsd);
}

export async function loadCoin(coin: string): Promise<RiskRow | null> {
  const markets = await perpMarkets();
  const m = markets.find((x) => x.name.toLowerCase() === coin.toLowerCase());
  if (!m) return null;
  const book = await l2Books(m.name);
  const d = depthFromBook(book);
  const d2 = d.depth.find((x) => x.band === 0.02)?.bidUsd ?? 0;
  const ltv = safeLtv(d2);
  const prev = Number(m.ctx.prevDayPx);
  const mark = Number(m.ctx.markPx);
  return {
    coin: m.name, mid: d.mid || mark, spreadBps: d.spreadBps, depth: d.depth, safeLtv: ltv,
    liqThreshold: ltv ? Math.min(0.9, ltv + LIQ_BUFFER) : 0, tier: tier(ltv),
    fundingApr: Number(m.ctx.funding) * 24 * 365, dayVolumeUsd: Number(m.ctx.dayNtlVlm), change24h: prev ? (mark - prev) / prev : 0
  };
}
