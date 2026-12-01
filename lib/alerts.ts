import { emit } from "./webhooks";
import { get, put } from "@vercel/blob";
import * as webpush from "web-push";
import { createHash } from "crypto";
import { BORROWS, LENDERS, loadLenderData, quotesFor, type BorrowKey, type CollateralKey } from "./rates";
import { felixTroves, lenderPositions, reserveStatuses } from "./onchain";
import { morphoPositions, vaultPositions } from "./morphoApi";
import { BUSY_BELOW, LEND_ASSETS, lendOffers, type LendAsset, type LendOffer } from "./lend";
import { netSummary } from "./net";
import { recordSnapshot } from "./portfolioHistory";
import { AAVE_MARKETS } from "./aave";
import { monitor } from "./status";
import type { ParamEvent } from "./paramWatch";
import { chanceWords, liqChance, realizedVol } from "./liqOdds";
import { recordHealth } from "./healthHistory";

/**
 * Borrow-rate alerts delivered as Web Push. Subscriptions and their rules live in one private blob.
 * A scheduled run checks live rates every 30 minutes and notifies at most once per rule per 12 hours.
 */
export type Rule =
  | { id: string; type: "below"; borrow: BorrowKey; collateral: CollateralKey; apy: number }
  | { id: string; type: "above"; lender: string; borrow: BorrowKey; collateral: CollateralKey; apy: number }
  | { id: string; type: "cheaper"; lender: string; borrow: BorrowKey; collateral: CollateralKey; pp: number }
  | { id: string; type: "health"; wallet: `0x${string}`; hf: number }
  | { id: string; type: "digest"; wallet: `0x${string}` }
  | { id: string; type: "price"; coin: "HYPE" | "BTC" | "ETH"; dir: "above" | "below"; px: number }
  | { id: string; type: "status" }
  | { id: string; type: "system" }
  | { id: string; type: "liquidity"; wallet: `0x${string}` }
  | { id: string; type: "odds"; wallet: `0x${string}`; pct: number };
export type PushSub = { endpoint: string; keys: { p256dh: string; auth: string } };
type Entry = { sub: PushSub; rules: Rule[]; created: number; last: Record<string, number> };
type Store = Record<string, Entry>;

const PATH = "alerts/v1.json";
const COOLDOWN_MS = 12 * 3600_000;
export const subId = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex").slice(0, 32);

async function read(): Promise<Store> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return {};
  try {
    const res = await get(PATH, { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return {};
    return (await new Response(res.stream).json()) as Store;
  } catch { return {}; }
}
async function write(s: Store) {
  await put(PATH, JSON.stringify(s), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

const validRule = (r: Rule): boolean =>
  r?.type === "status" ? r.id === "status" :
  r?.type === "system" ? r.id === "system" :
  r?.type === "liquidity" ? typeof r.id === "string" && r.id.length <= 60 && /^0x[0-9a-fA-F]{40}$/.test(r.wallet) :
  r?.type === "price" ? typeof r.id === "string" && r.id.length <= 60 && ["HYPE", "BTC", "ETH"].includes(r.coin) && (r.dir === "above" || r.dir === "below") && r.px > 0 && r.px < 1e7 :
  r?.type === "digest" ? typeof r.id === "string" && r.id.length <= 60 && /^0x[0-9a-fA-F]{40}$/.test(r.wallet) :
  r?.type === "health" ? typeof r.id === "string" && r.id.length <= 60 && /^0x[0-9a-fA-F]{40}$/.test(r.wallet) && r.hf >= 1.05 && r.hf <= 3 :
  r?.type === "odds" ? typeof r.id === "string" && r.id.length <= 60 && /^0x[0-9a-fA-F]{40}$/.test(r.wallet) && r.pct >= 1 && r.pct <= 50 :
  r && typeof r.id === "string" && r.id.length <= 40 && r.borrow in BORROWS && r.collateral in { HYPE: 1, kHYPE: 1, BTC: 1, ETH: 1 } &&
  (r.type === "below" ? r.apy > 0 && r.apy < 100 : r.type === "above" ? r.apy > 0 && r.apy < 100 && Object.values(LENDERS).some((l) => l.id === r.lender) : r.type === "cheaper" ? r.pp > 0 && r.pp < 50 && Object.values(LENDERS).some((l) => l.id === r.lender) : false);

export async function saveAlerts(sub: PushSub, rules: Rule[]) {
  if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Bad subscription");
  const clean = rules.filter(validRule).slice(0, 20);
  const s = await read();
  const id = subId(sub.endpoint);
  if (clean.length === 0) delete s[id];
  else s[id] = { sub, rules: clean, created: s[id]?.created ?? Date.now(), last: s[id]?.last ?? {} };
  if (Object.keys(s).length > 5000) throw new Error("Alert capacity reached");
  await write(s);
  return clean;
}
export async function rulesFor(endpoint: string) { return (await read())[subId(endpoint)]?.rules ?? []; }

function vapid() {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error("VAPID keys missing");
  webpush.setVapidDetails("https://github.com/AmphoraMarkets/Amphora", pub, priv);
}

const fmt = (n: number) => `${n.toFixed(2)}%`;
const lname = (id: string) => Object.values(LENDERS).find((l) => l.id === id)?.name ?? id;

/** Evaluates every rule against live rates and sends due notifications. */
export async function runAlerts() {
  vapid();
  const store = await read();
  const ids = Object.keys(store);
  if (ids.length === 0) return { subs: 0, sent: 0, removed: 0 };
  const [rows, st] = await Promise.all([loadLenderData(), reserveStatuses().catch(() => null)]);
  const cache = new Map<string, { id: string; apy: number; open: boolean }[]>();
  const quotes = (c: CollateralKey, b: BorrowKey) => {
    const k = `${c}:${b}`;
    if (!cache.has(k)) cache.set(k, quotesFor(rows, c, b).map((q) => ({
      id: q.lender.id, apy: q.borrowApy,
      open: !(q.lender.id in AAVE_MARKETS) || !st || (!!st.get(`${q.lender.id}:collateral:${c}`)?.open && !!st.get(`${q.lender.id}:borrow:${b}`)?.open)
    })));
    return cache.get(k)!;
  };
  let sent = 0, removed = 0;
  const now = Date.now();
  for (const id of ids) {
    const e = store[id];
    for (const r of e.rules) {
      if (r.type === "health" || r.type === "odds" || r.type === "digest" || r.type === "price" || r.type === "status" || r.type === "system" || r.type === "liquidity") continue;
      if (now - (e.last[r.id] ?? 0) < COOLDOWN_MS) continue;
      const qs = quotes(r.collateral, r.borrow).filter((q) => q.open);
      const best = [...qs].sort((a, b) => a.apy - b.apy)[0];
      let msg: { title: string; body: string } | null = null;
      if (r.type === "below" && best && best.apy < r.apy) msg = { title: `${r.borrow} borrow now ${fmt(best.apy)}`, body: `${lname(best.id)} dropped below your ${fmt(r.apy)} alert (against ${r.collateral}).` };
      if (r.type === "above") { const q = qs.find((x) => x.id === r.lender); if (q && q.apy > r.apy) msg = { title: `${lname(r.lender)} ${r.borrow} rate is ${fmt(q.apy)}`, body: `Above your ${fmt(r.apy)} limit. Compare routes or move the loan on Amphora.` }; }
      if (r.type === "cheaper") { const mine = qs.find((x) => x.id === r.lender); if (mine && best && best.id !== r.lender && mine.apy - best.apy >= r.pp) msg = { title: `Cheaper ${r.borrow} on ${lname(best.id)}`, body: `${fmt(best.apy)} vs ${fmt(mine.apy)} on ${lname(r.lender)}. Refinance from your Dashboard.` }; }
      if (!msg) continue;
      try {
        await webpush.sendNotification(e.sub, JSON.stringify({ ...msg, url: r.type === "cheaper" ? "/app" : `/app/borrow?collateral=${r.collateral}` }), { TTL: 6 * 3600 });
        e.last[r.id] = now; sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { delete store[id]; removed++; break; }
      }
    }
  }
  if (sent || removed) await write(store);
  return { subs: ids.length, sent, removed };
}

type Loan = { label: string; hf: number; rescue: string; coin: "HYPE" | "BTC" | "ETH" | null };
// Which volatile asset drives a loan's risk (staked HYPE counts as HYPE); null for stablecoin-only collateral.
const volCoin = (syms: string[]): Loan["coin"] => syms.some((x) => /HYPE/i.test(x)) ? "HYPE" : syms.some((x) => /BTC/i.test(x)) ? "BTC" : syms.some((x) => /ETH/i.test(x)) ? "ETH" : null;
/** Every open loan of a wallet with its health factor: HyperLend/HypurrFi, Felix troves and Morpho markets. */
export async function loansOf(wallet: `0x${string}`): Promise<Loan[]> {
  const [aave, felix, morpho] = await Promise.all([
    lenderPositions(wallet).catch(() => []),
    felixTroves(wallet).catch(() => []),
    morphoPositions(wallet).catch(() => [])
  ]);
  return [
    ...aave.filter((p) => p.healthFactor != null && p.debtUsd > 1).map((p) => ({ label: `${p.name} loan`, hf: p.healthFactor as number, rescue: `aave:${p.id}`, coin: volCoin(p.supplied.filter((x) => x.collateral).map((x) => x.symbol)) })),
    ...felix.filter((t) => t.debt > 0).map((t) => ({ label: `Felix ${t.branch} trove`, hf: t.healthFactor, rescue: `felix:${t.id}`, coin: volCoin([t.branch]) })),
    ...morpho.filter((m) => m.healthFactor != null && m.debt > 0).map((m) => ({ label: `Morpho ${m.market.collateral.symbol}/${m.market.loan.symbol}`, hf: m.healthFactor as number, rescue: `morpho:${m.market.id}`, coin: volCoin([m.market.collateral.symbol]) }))
  ];
}

/**
 * 30-day liquidation chance of a loan at its collateral's recent volatility. Treats all collateral as the volatile
 * asset, which overstates the risk a little for mixed collateral: the safe side for an alert.
 */
function loanOdds(l: Loan, vols: Map<string, number>): number {
  const sigma = l.coin ? vols.get(l.coin) ?? 0 : 0;
  if (!sigma || l.hf <= 0) return 0;
  return liqChance(1, Math.min(1, 1 / l.hf), sigma, 30);
}

/**
 * Liquidation alerts: runs every 5 minutes. Pings when a watched wallet's loan drops under the chosen health factor,
 * again after 1 hour if it is still below 1.1, otherwise at most every 4 hours.
 */
export async function runHealth() {
  vapid();
  const store = await read();
  const memo = new Map<string, Promise<Loan[]>>();
  let checked = 0, sent = 0, removed = 0, vols: Map<string, number> | undefined;
  const now = Date.now();
  for (const [id, e] of Object.entries(store)) {
    for (const r of e.rules) {
      if (r.type === "odds") {
        if (!memo.has(r.wallet) && memo.size >= 300) continue;
        if (!memo.has(r.wallet)) memo.set(r.wallet, loansOf(r.wallet).then(async (l) => { await recordHealth(r.wallet, Object.fromEntries(l.map((x) => [x.rescue, x.hf]))).catch(() => {}); return l; }));
        vols ??= await Promise.all((["HYPE", "BTC", "ETH"] as const).map((c) => realizedVol(c).then((v) => [c, v.dailyVol] as const).catch(() => [c, 0] as const))).then((x) => new Map(x));
        const top = (await memo.get(r.wallet)!).map((l) => ({ l, p: loanOdds(l, vols!) })).sort((a, b) => b.p - a.p)[0];
        checked++;
        if (!top || top.p * 100 < r.pct || now - (e.last[r.id] ?? 0) < 24 * 3600_000) continue;
        const msg = { title: `${top.l.label}: ${chanceWords(top.p)} chance of liquidation in 30 days`, body: `Above your ${r.pct}% alert at ${top.l.coin}'s recent volatility. Tap to add collateral or repay a little.`, url: `/app?rescue=${encodeURIComponent(top.l.rescue)}` };
        try {
          await webpush.sendNotification(e.sub, JSON.stringify(msg), { TTL: 3600 * 6 });
          e.last[r.id] = now; sent++;
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) { delete store[id]; removed++; break; }
        }
        continue;
      }
      if (r.type !== "health") continue;
      if (!memo.has(r.wallet) && memo.size >= 300) continue;
      if (!memo.has(r.wallet)) memo.set(r.wallet, loansOf(r.wallet).then(async (l) => { await recordHealth(r.wallet, Object.fromEntries(l.map((x) => [x.rescue, x.hf]))).catch(() => {}); return l; }));
      const worst = (await memo.get(r.wallet)!).sort((a, b) => a.hf - b.hf)[0];
      checked++;
      if (!worst || worst.hf >= r.hf) continue;
      const wait = worst.hf < 1.1 ? 3600_000 : 4 * 3600_000;
      if (now - (e.last[r.id] ?? 0) < wait) continue;
      const msg = { title: `${worst.label}: health ${worst.hf.toFixed(2)}`, body: worst.hf < 1.1 ? "Close to liquidation. Tap to repay or add collateral now." : `Below your ${r.hf} alert. Tap to repay or add collateral.`, url: `/app?rescue=${encodeURIComponent(worst.rescue)}` };
      try {
        await webpush.sendNotification(e.sub, JSON.stringify(msg), { TTL: 3600, urgency: "high" });
        e.last[r.id] = now; sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { delete store[id]; removed++; break; }
      }
    }
  }
  if (sent || removed) await write(store);
  return { checked, wallets: memo.size, sent, removed };
}

const money = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n) >= 100 ? Math.round(Math.abs(n)).toLocaleString("en-US") : Math.abs(n).toFixed(2)}`;

/** Monday digest: net interest per month, lowest health factor, and the cheapest HYPE-backed stablecoin loan now. */
export async function runDigest() {
  vapid();
  const store = await read();
  const subs = Object.entries(store).filter(([, e]) => e.rules.some((r) => r.type === "digest"));
  if (!subs.length) return { sent: 0, removed: 0 };
  const [rows, st] = await Promise.all([loadLenderData(), reserveStatuses().catch(() => null)]);
  const best = (["USDC", "USDT0"] as BorrowKey[]).flatMap((b) => quotesFor(rows, "HYPE", b).map((q) => ({ q, b })))
    .filter(({ q, b }) => !(q.lender.id in AAVE_MARKETS) || !st || (!!st.get(`${q.lender.id}:collateral:HYPE`)?.open && !!st.get(`${q.lender.id}:borrow:${b}`)?.open))
    .sort((x, y) => x.q.borrowApy - y.q.borrowApy)[0];
  const memo = new Map<string, Promise<{ net: number; hf: number | null; lines: number }>>();
  let sent = 0, removed = 0;
  const now = Date.now();
  for (const [id, e] of subs) {
    for (const r of e.rules) {
      if (r.type !== "digest" || now - (e.last[r.id] ?? 0) < 6 * 86400_000) continue;
      if (!memo.has(r.wallet)) memo.set(r.wallet, Promise.all([netSummary(r.wallet).catch(() => null), loansOf(r.wallet)]).then(async ([n, l]) => { if (n) await recordSnapshot(r.wallet, n).catch(() => {}); return { net: n?.netMonthUsd ?? 0, hf: l.length ? Math.min(...l.map((x) => x.hf)) : null, lines: n?.lines.length ?? 0 }; }));
      const w = await memo.get(r.wallet)!;
      const parts = [
        w.lines ? `Net interest ${money(w.net)}/mo` : "No open positions",
        w.hf != null ? `lowest health ${w.hf.toFixed(2)}` : null,
        best ? `cheapest HYPE→${best.b} loan: ${best.q.lender.name} ${best.q.borrowApy.toFixed(2)}%` : null
      ].filter(Boolean);
      try {
        await webpush.sendNotification(e.sub, JSON.stringify({ title: "Your Amphora week", body: parts.join(" · "), url: "/app" }), { TTL: 86400 });
        e.last[r.id] = now; sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { delete store[id]; removed++; break; }
      }
    }
  }
  if (sent || removed) await write(store);
  return { sent, removed };
}

/** One-shot price alerts (HYPE, BTC, ETH from Hyperliquid mids), checked with the 5-minute health run; fired rules are removed. */
export async function runPrice() {
  vapid();
  const store = await read();
  const has = Object.values(store).some((e) => e.rules.some((r) => r.type === "price"));
  if (!has) return { sent: 0 };
  const mids = (await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" }).then((r) => r.json())) as Record<string, string>;
  let sent = 0, changed = false;
  for (const [id, e] of Object.entries(store)) {
    const fired: string[] = [];
    for (const r of e.rules) {
      if (r.type !== "price") continue;
      const px = Number(mids[r.coin]);
      if (!px || (r.dir === "above" ? px < r.px : px > r.px)) continue;
      try {
        await webpush.sendNotification(e.sub, JSON.stringify({ title: `${r.coin} is ${r.dir} $${r.px.toLocaleString("en-US")}`, body: `Now $${px.toLocaleString("en-US", { maximumFractionDigits: px < 100 ? 3 : 0 })}. Tap to check your loans.`, url: "/app" }), { TTL: 1800, urgency: "high" });
        fired.push(r.id); sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { delete store[id]; changed = true; break; }
      }
    }
    if (fired.length && store[id]) { store[id].rules = store[id].rules.filter((r) => !fired.includes(r.id)); changed = true; }
  }
  if (changed) await write(store);
  return { sent };
}

/** Status monitor: probes every dependency and pushes incident open/close moments to /status subscribers. */
export async function runStatus() {
  const { checks, notify } = await monitor();
  let sent = 0, removed = 0;
  if (notify.length) {
    vapid();
    const store = await read();
    for (const [id, e] of Object.entries(store)) {
      if (!e.rules.some((r) => r.type === "status")) continue;
      for (const n of notify) {
        try { await webpush.sendNotification(e.sub, JSON.stringify({ ...n, url: "/status" }), { TTL: 3600, urgency: "high" }); sent++; }
        catch (err) { const code = (err as { statusCode?: number }).statusCode; if (code === 404 || code === 410) { delete store[id]; removed++; break; } }
      }
    }
    if (removed) await write(store);
  }
  const hour = Math.floor(Date.now() / 3600_000);
  await emit("status.incident", notify.map((n) => ({ key: `${n.title}:${hour}`, data: n }))).catch(() => null);
  return { down: checks.filter((c) => c.status === "down").map((c) => c.id), incidents: notify.length, sent, removed };
}

/**
 * Withdrawal-risk alerts for savers: when a pool or vault holding the wallet's deposit has less than 10% of its
 * funds free to withdraw (high utilization), push once per 12 hours per place.
 */
export async function runLiquidity() {
  vapid();
  const store = await read();
  const subs = Object.entries(store).filter(([, e]) => e.rules.some((r) => r.type === "liquidity"));
  if (!subs.length) return { subs: 0, sent: 0 };
  const offers = new Map<LendAsset, LendOffer[]>();
  const offersOf = async (a: LendAsset) => { if (!offers.has(a)) offers.set(a, await lendOffers(a).catch(() => [])); return offers.get(a)!; };
  const assetOf = (addr: string) => (Object.keys(LEND_ASSETS) as LendAsset[]).find((k) => LEND_ASSETS[k].address.toLowerCase() === addr.toLowerCase());
  let sent = 0, removed = 0;
  const now = Date.now();
  for (const [id, e] of subs) {
    for (const r of e.rules) {
      if (r.type !== "liquidity") continue;
      const [pools, vaults] = await Promise.all([lenderPositions(r.wallet).catch(() => []), vaultPositions(r.wallet).catch(() => [])]);
      const held: { key: string; asset: LendAsset; usd: number; where: string }[] = [];
      for (const p of pools) for (const s of p.supplied) { const a = assetOf(s.address); if (a) held.push({ key: p.id, asset: a, usd: 0, where: p.name }); }
      for (const v of vaults) { const a = assetOf(v.vault.asset.address); if (a) held.push({ key: `vault:${v.vault.address}`, asset: a, usd: v.usd, where: v.vault.name }); }
      for (const h of held) {
        const o = (await offersOf(h.asset)).find((x) => x.lenderId === h.key);
        if (o?.liquidShare == null || o.liquidShare >= BUSY_BELOW) continue;
        const k = `${r.id}:${h.key}:${h.asset}`;
        if (now - (e.last[k] ?? 0) < COOLDOWN_MS) continue;
        const msg = { title: `${h.where}: withdrawals are tight`, body: `Only ${(o.liquidShare * 100).toFixed(1)}% of the ${h.asset} there can be withdrawn right now. Rates usually rise until borrowers repay; withdraw what you can or wait.`, url: "/app/earn?tab=pools&asset=" + h.asset };
        try { await webpush.sendNotification(e.sub, JSON.stringify(msg), { TTL: 6 * 3600 }); e.last[k] = now; sent++; }
        catch (err) { const code = (err as { statusCode?: number }).statusCode; if (code === 404 || code === 410) { delete store[id]; removed++; break; } }
      }
    }
  }
  if (sent || removed) await write(store);
  return { subs: subs.length, sent, removed };
}

/**
 * Pushes lender and curator parameter changes to the wallets they touch: a cut in LTV or liquidation threshold,
 * a freeze, pause or borrowing stop on an asset the wallet supplies or borrows there, and fee or market changes in
 * a Morpho vault the wallet holds. Goes to everyone with liquidation or withdrawal-risk alerts for that wallet.
 */
export async function runParamAlerts(events: ParamEvent[]) {
  if (!events.length) return { events: 0, sent: 0 };
  vapid();
  const store = await read();
  let sent = 0, removed = 0;
  const posCache = new Map<string, Promise<{ pools: Awaited<ReturnType<typeof lenderPositions>>; vaults: Awaited<ReturnType<typeof vaultPositions>> }>>();
  const posOf = (w: `0x${string}`) => {
    const k = w.toLowerCase();
    if (!posCache.has(k)) posCache.set(k, Promise.all([lenderPositions(w).catch(() => []), vaultPositions(w).catch(() => [])]).then(([pools, vaults]) => ({ pools, vaults })));
    return posCache.get(k)!;
  };
  for (const [id, e] of Object.entries(store)) {
    const wallets = [...new Set(e.rules.filter((r) => r.type === "health" || r.type === "odds" || r.type === "liquidity").map((r) => (r as { wallet: `0x${string}` }).wallet.toLowerCase() as `0x${string}`))];
    for (const w of wallets) {
      const { pools, vaults } = await posOf(w);
      const msgs: { title: string; body: string; url: string }[] = [];
      for (const ev of events) {
        if (ev.vault) {
          const held = vaults.find((v) => v.vault.address.toLowerCase() === ev.vault);
          if (held && (ev.field === "Markets" || ev.field === "Performance fee" || ev.field === "Pending change")) msgs.push({ title: `${ev.subject}: ${ev.field.toLowerCase()} changed`, body: `${ev.from || "none"} → ${ev.to || "none"}. You hold ${held.assets.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${held.vault.asset.symbol} there.`, url: `/vaults/${held.vault.address}` });
          continue;
        }
        if (ev.kind !== "risk") continue;
        const p = pools.find((x) => x.id === ev.protocolId);
        if (!p) continue;
        const touches = [...p.supplied, ...p.borrowed].some((t) => t.address.toLowerCase() === ev.asset);
        if (!touches) continue;
        const hf = p.healthFactor != null ? ` Your health there is now ${p.healthFactor.toFixed(2)}.` : "";
        msgs.push({ title: `${ev.protocol} changed ${ev.subject}`, body: `${ev.field}: ${ev.from} → ${ev.to}.${hf}`, url: "/app" });
      }
      for (const m of msgs.slice(0, 3)) {
        try { await webpush.sendNotification(e.sub, JSON.stringify(m), { TTL: 12 * 3600, urgency: "high" }); sent++; }
        catch (err) { const code = (err as { statusCode?: number }).statusCode; if (code === 404 || code === 410) { delete store[id]; removed++; break; } }
      }
    }
  }
  if (removed) await write(store);
  return { events: events.length, sent, removed };
}

/** System-risk alerts: a lender, market or vault's safety grade fell, or a liquidation cascade got closer. */
export async function runSystem(events: { title: string; body: string; url: string }[]) {
  if (!events.length) return { sent: 0 };
  vapid();
  const store = await read();
  let sent = 0, removed = 0;
  for (const [id, e] of Object.entries(store)) {
    if (!e.rules.some((r) => r.type === "system")) continue;
    for (const n of events.slice(0, 5)) {
      try { await webpush.sendNotification(e.sub, JSON.stringify(n), { TTL: 6 * 3600 }); sent++; }
      catch (err) { const code = (err as { statusCode?: number }).statusCode; if (code === 404 || code === 410) { delete store[id]; removed++; break; } }
    }
  }
  if (removed) await write(store);
  return { sent, removed };
}
