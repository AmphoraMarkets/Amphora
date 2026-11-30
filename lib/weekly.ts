import { get, put } from "@vercel/blob";
import { grades } from "./grades";
import { cascade } from "./cascade";
import { badDebt } from "./badDebt";
import { paramFeed } from "./paramWatch";
import { oracleIncidents, readOracles } from "./oracles";
import { loadLenderData, quotesFor } from "./rates";
import { lendOffers } from "./lend";

/**
 * "State of HyperEVM Credit": a weekly snapshot of Amphora's risk data, frozen every Monday so each issue keeps its
 * own numbers and the next one can say what changed. The live page shows the current week until it is frozen.
 */
export type WeekGrade = { key: string; name: string; kind: string; grade: string; score: number; sizeUsd: number };
export type Week = {
  id: string; at: number;
  grades: WeekGrade[];
  badDebt: { total: number; byProtocol: Record<string, number>; coverage: number };
  cascade: { coin: string; mid: number; at20: number; bid5: number; overAt: number | null }[];
  oracles: { off: number; watch: number; total: number; incidents: number; offList: string[] };
  params: { total: number; risk: number; top: { protocol: string; subject: string; field: string; from: string; to: string }[] };
  rates: { borrowUsdc: { name: string; apy: number } | null; supplyUsdc: { name: string; apy: number } | null };
};

const PATH = "state/weeks-v1.json";
const DAY = 86_400_000;

/** ISO week id, e.g. 2026-W49. */
export function weekId(t = Date.now()) {
  const d = new Date(t); d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = d.getUTCFullYear();
  const w = Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / DAY + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}

export async function readWeeks(): Promise<Week[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(PATH, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Week[]) : []; } catch { return []; }
}

export async function buildWeek(): Promise<Week> {
  const now = Date.now();
  const [gs, cz, bd, feed, inc, orc, rows, sup] = await Promise.all([
    grades().catch(() => []), cascade().catch(() => null), badDebt().catch(() => null), paramFeed().catch(() => ({ events: [] as never[] })),
    oracleIncidents().catch(() => ({ open: [], history: [] })), readOracles().catch(() => []), loadLenderData().catch(() => []), lendOffers("USDC").catch(() => [])
  ]);
  const wk = feed.events.filter((e) => now - e.at < 7 * DAY);
  const q = quotesFor(rows, "HYPE", "USDC").filter((x) => x.open !== false).sort((a, b) => a.borrowApy - b.borrowApy)[0];
  const s = sup.filter((o) => o.open && o.tvlUsd >= 500_000).sort((a, b) => b.apy - a.apy)[0];
  const off = orc.filter((o) => o.status === "bad");
  return {
    id: weekId(now), at: now,
    grades: gs.filter((g) => g.kind !== "morpho" || g.sizeUsd >= 500_000).map((g) => ({ key: g.key, name: g.name, kind: g.kind, grade: g.grade, score: Math.round(g.score * 100), sizeUsd: Math.round(g.sizeUsd) })),
    badDebt: { total: bd ? bd.byProtocol.reduce((a, p) => a + p.shortfallUsd, 0) : 0, byProtocol: Object.fromEntries((bd?.byProtocol ?? []).map((p) => [p.protocol, Math.round(p.shortfallUsd)])), coverage: bd?.coverage ?? 0 },
    cascade: (cz?.coins ?? []).map((c) => ({ coin: c.coin, mid: c.mid, at20: Math.round(c.steps.find((x) => x.drop === 0.2)?.soldUsd ?? 0), bid5: Math.round(c.bidDepth5), overAt: c.firstOverDepth })),
    oracles: { off: off.length, watch: orc.filter((o) => o.status === "watch").length, total: orc.length, incidents: inc.history.filter((h) => now - h.from < 7 * DAY).length + inc.open.length, offList: off.slice(0, 6).map((o) => `${o.protocol} ${o.asset}`) },
    params: { total: wk.length, risk: wk.filter((e) => e.kind === "risk").length, top: wk.filter((e) => e.kind === "risk").concat(wk.filter((e) => e.kind !== "risk")).slice(0, 8).map((e) => ({ protocol: e.protocol, subject: e.subject, field: e.field, from: e.from, to: e.to })) },
    rates: { borrowUsdc: q ? { name: q.lender.name, apy: q.borrowApy } : null, supplyUsdc: s ? { name: s.name, apy: s.apy } : null }
  };
}

/** Monday schedule: freeze this week's issue (once). */
export async function freezeWeek() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const weeks = await readWeeks();
  const id = weekId();
  if (weeks.some((w) => w.id === id)) return null;
  const w = await buildWeek();
  await put(PATH, JSON.stringify([...weeks, w].slice(-104)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { id: w.id };
}

/** The issue for `id` (or the latest frozen one, or a live build when none exists), with the issue before it. */
export async function issue(id?: string): Promise<{ week: Week; prev: Week | null; live: boolean; ids: string[] } | null> {
  const weeks = await readWeeks();
  const ids = weeks.map((w) => w.id).reverse();
  if (id) {
    const i = weeks.findIndex((w) => w.id === id);
    if (i < 0) return null;
    return { week: weeks[i], prev: weeks[i - 1] ?? null, live: false, ids };
  }
  if (weeks.length && weeks.at(-1)!.id === weekId()) return { week: weeks.at(-1)!, prev: weeks.at(-2) ?? null, live: false, ids };
  return { week: await buildWeek(), prev: weeks.at(-1) ?? null, live: true, ids };
}
