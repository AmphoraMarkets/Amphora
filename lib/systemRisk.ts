import { get, put } from "@vercel/blob";
import { grades, type Grade } from "./grades";
import { cascade } from "./cascade";

/**
 * System-risk watch (every 30 minutes): compares today's safety grades and liquidation map with the last run and
 * reports what got worse. Grade drops count for anything with at least $1M in it; the liquidation map reports a coin
 * when selling would first exceed the order book at a drop of 15% or less, and that drop got smaller.
 */
const PATH = "system/state-v1.json";
type State = { grades: Record<string, Grade["grade"]>; cascade: Record<string, number | null>; at: number };
export type SystemEvent = { key: string; title: string; body: string; url: string; kind: "grade" | "cascade"; subject: string; from: string; to: string };
const ORDER = { A: 0, B: 1, C: 2, D: 3 } as const;

async function readState(): Promise<State | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try { const r = await get(PATH, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as State) : null; } catch { return null; }
}

export async function watchSystem(): Promise<SystemEvent[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  const [prev, gs, cz] = await Promise.all([readState(), grades(), cascade()]);
  if (!gs.length) return [];
  const now: State = { at: Date.now(), grades: Object.fromEntries(gs.map((g) => [g.key, g.grade])), cascade: Object.fromEntries(cz.coins.map((c) => [c.coin, c.firstOverDepth])) };
  const ev: SystemEvent[] = [];
  if (prev) {
    for (const g of gs) {
      const was = prev.grades[g.key];
      if (!was || g.sizeUsd < 1_000_000 || ORDER[g.grade] <= ORDER[was]) continue;
      const worst = [...g.checks].sort((a, b) => a.score - b.score)[0];
      ev.push({ key: `grade:${g.key}:${was}>${g.grade}:${new Date().toISOString().slice(0, 10)}`, kind: "grade", subject: g.name, from: was, to: g.grade, url: "/grades",
        title: `${g.name} safety grade fell ${was} → ${g.grade}`, body: worst ? `${worst.label}: ${worst.note}` : "Open the grades page for the checks." });
    }
    for (const c of cz.coins) {
      const was = prev.cascade[c.coin] ?? null, is = c.firstOverDepth;
      if (is == null || is > 0.15 || (was != null && is >= was)) continue;
      const step = c.steps.find((s) => s.drop === is);
      ev.push({ key: `cascade:${c.coin}:${is}:${new Date().toISOString().slice(0, 10)}`, kind: "cascade", subject: c.coin, from: was == null ? "none" : `-${Math.round(was * 100)}%`, to: `-${Math.round(is * 100)}%`, url: "/liquidation-map",
        title: `${c.coin}: liquidations would outrun the order book at −${Math.round(is * 100)}%`, body: `About $${((step?.soldUsd ?? 0) / 1e6).toFixed(1)}M of collateral would be sold against $${(c.bidDepth5 / 1e6).toFixed(1)}M of bids within 5%.` });
    }
  }
  await put(PATH, JSON.stringify(now), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return ev;
}
