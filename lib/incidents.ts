import { get, put } from "@vercel/blob";
import { radar } from "./radar";
import { readOracles } from "./oracles";
import { badDebt } from "./badDebt";
import { loadRisk } from "./riskdata";
import { cascade } from "./cascade";
import { riskCoin } from "./vaultFlags";

/**
 * Automatic incident pages. Every 5 minutes Amphora looks for: a liquidation of $250K or more (liquidations on the same
 * market within 24 hours join one incident), a lender oracle 5% or more away from Hyperliquid, and bad debt rising by
 * $50K or more since the last check. Each incident keeps a timeline and the market context at the time (price and
 * 24h move, order-book depth, where the liquidation cascade stood) and closes after 24 quiet hours.
 */
export type Incident = {
  id: string; kind: "liquidation" | "oracle" | "bad-debt"; title: string; subject: string; coin: string | null;
  startedAt: number; updatedAt: number; status: "open" | "resolved";
  totalUsd: number; events: number;
  timeline: { t: number; text: string; tx?: string }[];
  context: { price?: number; change24h?: number; bidDepth5?: number; cascadeOverAt?: number | null };
  links: { label: string; href: string }[];
};
type Store = { incidents: Incident[]; seen: Record<string, number>; badDebtUsd?: number };

const PATH = "incidents/v1.json";
const LIQ_MIN = 250_000, ORACLE_MIN = 0.05, BAD_MIN = 50_000, QUIET = 24 * 3600_000;
const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}K`);

export async function readIncidents(): Promise<Incident[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(PATH, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Store).incidents : []; } catch { return []; }
}
async function readStore(): Promise<Store> {
  try { const r = await get(PATH, { access: "private", useCache: false }); if (r && r.statusCode === 200) return (await new Response(r.stream).json()) as Store; } catch { /* new */ }
  return { incidents: [], seen: {} };
}

async function context(coin: string | null): Promise<Incident["context"]> {
  if (!coin) return {};
  const [risk, cz] = await Promise.all([loadRisk(14).catch(() => []), cascade().catch(() => null)]);
  const r = risk.find((x) => x.coin === coin), c = cz?.coins.find((x) => x.coin === coin);
  return { price: r?.mid, change24h: r?.change24h, bidDepth5: r?.depth.find((d) => d.band === 0.05)?.bidUsd, cascadeOverAt: c?.firstOverDepth ?? null };
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** One detection pass; returns incidents opened or updated in this pass. */
export async function detectIncidents(): Promise<Incident[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  const s = await readStore();
  const now = Date.now();
  const touched = new Map<string, Incident>();
  const open = (kind: Incident["kind"], subject: string) => s.incidents.find((i) => i.kind === kind && i.subject === subject && i.status === "open");
  const start = async (kind: Incident["kind"], subject: string, title: string, coin: string | null, links: Incident["links"]) => {
    const inc: Incident = { id: `${new Date(now).toISOString().slice(0, 10)}-${kind}-${slug(subject)}`, kind, title, subject, coin, startedAt: now, updatedAt: now, status: "open", totalUsd: 0, events: 0, timeline: [], context: await context(coin), links };
    if (s.incidents.some((i) => i.id === inc.id)) inc.id += `-${now.toString(36).slice(-4)}`;
    s.incidents.unshift(inc);
    return inc;
  };

  // 1. Large liquidations.
  const r = await radar().catch(() => null);
  for (const l of r?.liquidations ?? []) {
    if (l.repaidUsd < LIQ_MIN || s.seen[`liq:${l.tx}`] || now - l.time > 6 * 3600_000) continue;
    s.seen[`liq:${l.tx}`] = now;
    const subject = `${l.protocol} ${l.market}`;
    const coin = riskCoin(l.market.split("/")[0] ?? "") ?? null;
    const inc = open("liquidation", subject) ?? await start("liquidation", subject, `Large liquidation on ${subject}`, coin, [{ label: "Liquidation radar", href: "/radar" }, { label: "Liquidation map", href: "/liquidation-map" }]);
    inc.totalUsd += l.repaidUsd; inc.events++; inc.updatedAt = now;
    inc.timeline.push({ t: l.time, text: `${money(l.repaidUsd)} of debt repaid by liquidating ${l.borrower.slice(0, 6)}…${l.borrower.slice(-4)}`, tx: l.tx });
    if (inc.events > 1) inc.title = `${inc.events} liquidations on ${subject} (${money(inc.totalUsd)})`;
    touched.set(inc.id, inc);
  }
  // 2. Oracles far off market.
  for (const o of await readOracles().catch(() => [])) {
    if (o.deviation == null || Math.abs(o.deviation) < ORACLE_MIN) continue;
    const subject = `${o.protocol} ${o.market ?? o.asset}`;
    const key = `oracle:${o.id}:${Math.floor(now / QUIET)}`;
    const inc = open("oracle", subject) ?? await start("oracle", subject, `${subject} oracle ${(o.deviation * 100).toFixed(1)}% off Hyperliquid`, riskCoin(o.asset), [{ label: "Oracle monitor", href: "/oracles" }]);
    if (!s.seen[key]) { s.seen[key] = now; inc.timeline.push({ t: now, text: `Oracle price $${o.priceUsd.toPrecision(5)} vs Hyperliquid $${o.refUsd?.toPrecision(5)} (${(o.deviation * 100).toFixed(1)}%)${o.ageSec != null ? `, last update ${Math.round(o.ageSec / 3600)} h ago` : ""}` }); inc.events++; }
    inc.updatedAt = now;
    touched.set(inc.id, inc);
  }
  // 3. Bad debt jumps.
  const bd = await badDebt().catch(() => null);
  if (bd) {
    const total = bd.byProtocol.reduce((a, p) => a + p.shortfallUsd, 0);
    if (s.badDebtUsd != null && total - s.badDebtUsd >= BAD_MIN) {
      const top = bd.byMarket[0];
      const inc = open("bad-debt", "HyperEVM") ?? await start("bad-debt", "HyperEVM", "Bad debt rising on HyperEVM lenders", top?.market ? riskCoin(top.market.split("/")[0]) : null, [{ label: "Bad debt tracker", href: "/bad-debt" }]);
      inc.timeline.push({ t: now, text: `Bad debt up ${money(total - s.badDebtUsd)} to ${money(total)}${top ? `; largest in ${top.protocol} ${top.market}` : ""}` });
      inc.totalUsd = total; inc.events++; inc.updatedAt = now;
      touched.set(inc.id, inc);
    }
    s.badDebtUsd = total;
  }
  // Close quiet incidents; keep the store small.
  for (const i of s.incidents) if (i.status === "open" && now - i.updatedAt > QUIET) { i.status = "resolved"; i.timeline.push({ t: now, text: "No new events for 24 hours: closed." }); }
  for (const [k, t] of Object.entries(s.seen)) if (now - t > 14 * 86_400_000) delete s.seen[k];
  s.incidents = s.incidents.slice(0, 200);
  await put(PATH, JSON.stringify(s), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return [...touched.values()];
}

/** A short post for X about an incident (plain text, under 280 characters). */
export function shareText(i: Incident, site: string) {
  const ctx = i.context.price && i.coin ? ` ${i.coin} $${i.context.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}${i.context.change24h != null ? ` (${i.context.change24h >= 0 ? "+" : ""}${(i.context.change24h * 100).toFixed(1)}% 24h)` : ""}.` : "";
  return `${i.title}.${ctx} Timeline and context: ${site}/incidents/${i.id}`.slice(0, 280);
}
